import { BROWSER_UA, PAGE_HEADERS, decodeEntities, fetchWithTimeout } from '../http';
import { codecName, parseDash, type DashRep } from './dash';
import { ExtractError, type ExtractResult, type RawMedia } from './types';

const HOST_RE = /(^|\.)(facebook\.com|fb\.watch|fb\.com)$/i;

export function isFacebookUrl(url: URL): boolean {
  return HOST_RE.test(url.hostname);
}

/** Finds the video ID in the many URL shapes Facebook uses. */
function videoIdFrom(url: URL): string | undefined {
  const v = url.searchParams.get('v');
  if (v && /^\d+$/.test(v)) return v;
  return url.pathname.match(/\/(?:reel|videos|watch)\/(?:[^/]+\/)?(\d{8,})/)?.[1];
}

async function fetchPage(url: string): Promise<{ html: string; finalUrl: URL }> {
  const res = await fetchWithTimeout(url, { headers: PAGE_HEADERS, redirect: 'follow' });
  if (!res.ok) throw new ExtractError('Facebook did not respond. Please try again in a moment.', 502);
  return { html: await res.text(), finalUrl: new URL(res.url) };
}

function jsonString(raw: string): string {
  return JSON.parse(`"${raw}"`) as string;
}

/**
 * A Facebook page can embed several videos (e.g. suggestions), so take the
 * stream URLs that sit next to the requested video ID when we know it.
 */
function findStreams(html: string, id?: string): { hd?: string; sd?: string } {
  const found = [...html.matchAll(/"browser_native_(hd|sd)_url":"([^"]+)"/g)].map((m) => ({
    quality: m[1] as 'hd' | 'sd',
    url: jsonString(m[2]),
    at: m.index ?? 0,
  }));
  // The HD and SD keys sit side by side (in either order) in the same video object.
  const near = id
    ? found.filter((f) => html.slice(Math.max(0, f.at - 4000), f.at + 4000).includes(`"${id}"`))
    : [];
  const pool = near.length ? near : found;
  const anchor = pool[0];
  if (anchor) {
    const pick = (q: 'hd' | 'sd') =>
      pool.filter((f) => f.quality === q && Math.abs(f.at - anchor.at) < 6000).sort((a, b) => a.at - b.at)[0]?.url;
    return { hd: pick('hd'), sd: pick('sd') };
  }
  // Older page layouts.
  const hd = html.match(/"(?:hd_src|playable_url_quality_hd)":"([^"]+)"/)?.[1];
  const sd = html.match(/"(?:sd_src|playable_url)":"([^"]+)"/)?.[1];
  return { hd: hd && jsonString(hd), sd: sd && jsonString(sd) };
}

/** The DASH manifest of the requested video (same proximity rule as the native URLs). */
function findDash(html: string, id?: string): DashRep[] {
  const found = [...html.matchAll(/"dash_manifest(?:_xml_string)?":"((?:[^"\\]|\\.)*)"/g)];
  const match = found.find((m) => !id || html.slice(Math.max(0, (m.index ?? 0) - 6000), (m.index ?? 0) + 6000).includes(`"${id}"`)) ?? found[0];
  return match ? parseDash(jsonString(match[1])) : [];
}

/**
 * Facebook's progressive "HD" file stops at 720p. Higher resolutions only exist as
 * separate video and audio DASH streams, which the server merges on download.
 */
function mergedOptions(reps: DashRep[], headers: Record<string, string>): RawMedia[] {
  const audio = reps.filter((r) => r.kind === 'audio').sort((a, b) => b.bandwidth - a.bandwidth)[0];
  if (!audio) return [];
  const best = new Map<number, DashRep>();
  for (const r of reps) {
    if (r.kind !== 'video' || !r.quality || r.quality < 1080) continue;
    const prev = best.get(r.quality);
    if (!prev || r.bandwidth > prev.bandwidth) best.set(r.quality, r);
  }
  return [...best.values()]
    .sort((a, b) => (b.quality ?? 0) - (a.quality ?? 0))
    .map((r) => {
      const codec = codecName(r.codecs);
      return {
        kind: 'video' as const,
        label: `${r.quality}p${r.quality === 1440 ? ' (2K)' : r.quality === 2160 ? ' (4K)' : ''}${codec ? ` · ${codec}` : ''}`,
        url: r.url,
        audioUrl: audio.url,
        ext: 'mp4' as const,
        headers,
        width: r.width,
        height: r.height,
        note: codec === 'AV1' ? 'Sharpest. AV1 needs a recent phone or browser. Use HD if it won’t play.' : undefined,
      };
    });
}

function meta(html: string, property: string): string | undefined {
  const raw = html.match(new RegExp(`<meta[^>]+property="${property}"[^>]+content="([^"]*)"`))?.[1];
  return raw ? decodeEntities(raw) : undefined;
}

function cleanTitle(html: string): string | undefined {
  // og:title looks like "9.3M views · 6.2K reactions | The actual caption".
  const og = meta(html, 'og:title')?.replace(/^[^|]*(views|reactions)[^|]*\|\s*/i, '');
  const page = decodeEntities(html.match(/<title>([^<]*)<\/title>/)?.[1] ?? '').replace(/\s*\|\s*Facebook\s*$/, '');
  const title = (og || meta(html, 'og:description') || page).replace(/\s+/g, ' ').trim();
  return title && !/^(facebook|video|log in)/i.test(title) ? title : undefined;
}

export async function extractFacebook(input: URL): Promise<ExtractResult> {
  // Share links (facebook.com/share/v/..., fb.watch/...) only reveal the video ID after redirecting.
  let { html, finalUrl } = await fetchPage(input.href);
  const id = videoIdFrom(finalUrl) ?? videoIdFrom(input);
  let streams = findStreams(html, id);

  // Some URL shapes (watch?v=) land on a generic page; the reel and video URLs carry the data.
  for (const alt of id ? [`https://www.facebook.com/reel/${id}`, `https://www.facebook.com/x/videos/${id}/`] : []) {
    if (streams.hd || streams.sd) break;
    ({ html } = await fetchPage(alt));
    streams = findStreams(html, id);
  }

  if (!streams.hd && !streams.sd) {
    if (/login|checkpoint/.test(finalUrl.pathname)) {
      throw new ExtractError('This video is private or only visible to logged-in users, so it cannot be downloaded.', 404);
    }
    throw new ExtractError(
      'No public video was found at this link. Make sure the video is public and the link is copied from the Share button.',
      404,
    );
  }

  const headers = { 'User-Agent': BROWSER_UA };
  const media: RawMedia[] = mergedOptions(findDash(html, id), headers);
  if (streams.hd) {
    media.push({ kind: 'video', label: 'HD · H.264', url: streams.hd, ext: 'mp4', headers, note: 'Plays on every device.' });
  }
  if (streams.sd) media.push({ kind: 'video', label: 'SD · Smaller file', url: streams.sd, ext: 'mp4', headers });

  const ms = Number(html.match(/"playable_duration_in_ms":(\d+)/)?.[1]);
  return {
    platform: 'facebook',
    id: id ?? 'video',
    title: cleanTitle(html) ?? 'Facebook video',
    thumbnail: meta(html, 'og:image'),
    durationSec: Number.isFinite(ms) && ms > 0 ? Math.round(ms / 1000) : undefined,
    media,
  };
}
