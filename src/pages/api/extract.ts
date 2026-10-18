import type { APIRoute } from 'astro';
import { ExtractError, extract, type RawMedia } from '../../lib/extract';
import { rateLimited } from '../../lib/rate-limit';
import { remoteSize } from '../../lib/size';
import { createToken } from '../../lib/token';

export const prerender = false;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

function fileStem(platform: string, author: string | undefined, id: string): string {
  const who = (author ?? '').replace(/[^\w.-]+/g, '').slice(0, 40);
  return [platform, who, id].filter(Boolean).join('-');
}

function fileSuffix(m: RawMedia, index: number, numbered: boolean): string {
  if (numbered) return `-${index + 1}`;
  if (m.kind === 'audio') return '-audio';
  const p = m.label.match(/^(\d{3,4})p/)?.[1];
  if (/watermark/i.test(m.label) && !/no watermark/i.test(m.label)) return '-watermark';
  if (/^SD/.test(m.label)) return '-sd';
  return p ? `-${p}p` : '';
}

/** Sizes for videos and audio only. A slideshow can have dozens of photos. */
async function sizeOf(m: RawMedia): Promise<number | undefined> {
  if (m.kind === 'image') return undefined;
  const [a, b] = await Promise.all([remoteSize(m.url, m.headers), m.audioUrl ? remoteSize(m.audioUrl, m.headers) : 0]);
  return a !== undefined && b !== undefined ? a + b : undefined;
}

export const POST: APIRoute = async ({ request, clientAddress }) => {
  if (rateLimited(clientAddress, 20)) {
    return json({ error: 'Too many requests. Please wait a minute and try again.' }, 429);
  }

  let url: unknown;
  try {
    ({ url } = await request.json());
  } catch {
    return json({ error: 'Invalid request.' }, 400);
  }
  if (typeof url !== 'string' || url.length > 2000) return json({ error: 'Please paste a video link.' }, 400);

  try {
    const result = await extract(url);
    const stem = fileStem(result.platform, result.author, result.id);
    const numbered = result.media.filter((m) => m.kind !== 'audio').length > 1 && result.platform !== 'facebook' && result.platform !== 'tiktok';
    const photoSet = result.media.filter((m) => m.kind === 'image').length > 1;
    const sizes = await Promise.all(result.media.map(sizeOf));

    return json({
      platform: result.platform,
      title: result.title,
      author: result.author,
      durationSec: result.durationSec,
      thumbnail: result.thumbnail
        ? `/api/download?t=${createToken({ u: result.thumbnail, f: `${stem}-cover.jpg`, i: true })}`
        : undefined,
      media: result.media.map((m, n) => ({
        kind: m.kind,
        label: m.label,
        ext: m.ext,
        width: m.width,
        height: m.height,
        note: m.note,
        merged: !!m.audioUrl,
        sizeBytes: sizes[n],
        href: `/api/download?t=${createToken({
          u: m.url,
          a: m.audioUrl,
          h: m.headers,
          f: `${stem}${fileSuffix(m, n, numbered || (photoSet && m.kind === 'image'))}.${m.ext}`,
        })}`,
      })),
    });
  } catch (err) {
    if (err instanceof ExtractError) return json({ error: err.message }, err.status);
    console.error('extract failed', url, err);
    return json({ error: 'Something went wrong while fetching this link. Please try again.' }, 500);
  }
};
