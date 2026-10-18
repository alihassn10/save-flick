import { BROWSER_UAS, fetchWithTimeout, pageHeaders } from '../http';
import { ExtractError, type ExtractResult, type RawMedia } from './types';

const HOST_RE = /(^|\.)(instagram\.com|instagr\.am)$/i;
const CODE_RE = /\/(?:[\w.]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{5,40})/;

export function isInstagramUrl(url: URL): boolean {
  return HOST_RE.test(url.hostname);
}

interface IgMedia {
  __typename?: string;
  code?: string;
  /** 1 photo, 2 video, 8 carousel. */
  media_type?: number;
  original_width?: number;
  original_height?: number;
  display_uri?: string;
  image_versions2?: { candidates?: { url: string }[] };
  video_versions?: { type: number; url: string }[];
  video_dash_manifest?: string;
  carousel_media?: IgMedia[];
  user?: { username?: string };
  caption?: { text?: string } | null;
}

interface PolarisMedia {
  code?: string;
  /** Null when the post is private, age-gated or region-blocked for logged-out visitors. */
  if_not_gated_logged_out?: IgMedia | null;
}

function findPolaris(value: unknown): PolarisMedia | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const obj = value as Record<string, unknown>;
  if (obj.xig_polaris_media && typeof obj.xig_polaris_media === 'object') return obj.xig_polaris_media as PolarisMedia;
  for (const child of Object.values(obj)) {
    const hit = findPolaris(child);
    if (hit) return hit;
  }
  return undefined;
}

/**
 * Public posts are read from the logged-out post page. The media is in a Relay prefetch
 * (`xig_polaris_media`) inside one of the page's `application/json` script tags.
 * The old `/embed/captioned/` page now returns an error page for every post.
 */
async function fetchPost(code: string): Promise<IgMedia | undefined> {
  const start = Math.floor(Math.random() * BROWSER_UAS.length);
  for (let attempt = 0; attempt < 3; attempt++) {
    const ua = BROWSER_UAS[(start + attempt) % BROWSER_UAS.length];
    const res = await fetchWithTimeout(`https://www.instagram.com/p/${code}/`, { headers: pageHeaders(ua) });
    if (res.status === 404) return undefined;
    const html = await res.text();
    const json = [...html.matchAll(/<script type="application\/json"[^>]*>([\s\S]*?)<\/script>/g)]
      .map((m) => m[1])
      .find((s) => s.includes('"xig_polaris_media"'));
    if (!json) continue;
    const polaris = findPolaris(JSON.parse(json));
    if (polaris) return polaris.if_not_gated_logged_out ?? undefined;
  }
  return undefined;
}

/** The first candidate is the original size (its URL has no `s640x640`-style resize). */
function bestImage(m: IgMedia): string | undefined {
  return m.image_versions2?.candidates?.[0]?.url ?? m.display_uri;
}

function durationOf(m: IgMedia): number | undefined {
  const iso = m.video_dash_manifest?.match(/mediaPresentationDuration="PT(?:(\d+)H)?(?:(\d+)M)?([\d.]+)S"/);
  if (!iso) return undefined;
  return Math.round(Number(iso[1] ?? 0) * 3600 + Number(iso[2] ?? 0) * 60 + Number(iso[3]));
}

function toMedia(m: IgMedia, index: number, total: number): RawMedia | undefined {
  const suffix = total > 1 ? ` ${index + 1}` : '';
  const width = m.original_width;
  const height = m.original_height;
  // video_versions are progressive MP4s with sound, best first.
  const video = m.video_versions?.[0]?.url;
  if (video) {
    const p = width && height ? Math.min(width, height) : undefined;
    return {
      kind: 'video',
      label: total > 1 ? `Video${suffix}` : `${p ? `${p}p` : 'HD'} · MP4`,
      url: video,
      ext: 'mp4',
      width,
      height,
    };
  }
  const img = bestImage(m);
  return img ? { kind: 'image', label: `Photo${suffix}`, url: img, ext: 'jpg', width, height } : undefined;
}

export async function extractInstagram(input: URL): Promise<ExtractResult> {
  if (/\/stories\//.test(input.pathname)) {
    throw new ExtractError('Instagram Stories need a login to view, so they cannot be downloaded yet. Reels, videos and photo posts work.', 400);
  }
  const code = input.pathname.match(CODE_RE)?.[1];
  if (!code) throw new ExtractError('Paste a link to an Instagram post, Reel or video (instagram.com/p/… or /reel/…).');

  const post = await fetchPost(code);
  if (!post) {
    throw new ExtractError(
      'Instagram did not return this post. It may be private or deleted, or Instagram is busy. Please try again in a minute.',
      503,
    );
  }

  const items = post.carousel_media?.length ? post.carousel_media : [post];
  const media = items.map((m, i) => toMedia(m, i, items.length)).filter((m): m is RawMedia => !!m);
  if (media.length === 0) throw new ExtractError('No downloadable files were found in this post.', 404);

  const caption = post.caption?.text?.trim();
  return {
    platform: 'instagram',
    id: code,
    title: caption || 'Instagram post',
    author: post.user?.username ? `@${post.user.username}` : undefined,
    thumbnail: post.display_uri ?? bestImage(items[0]),
    durationSec: durationOf(post),
    media,
  };
}
