import type { APIRoute } from 'astro';
import { BROWSER_UA, fetchWithTimeout } from '../../lib/http';
import { MergeBusyError, mergeStreams } from '../../lib/merge';
import { rateLimited } from '../../lib/rate-limit';
import { readToken } from '../../lib/token';

export const prerender = false;

/** Defence in depth: even a validly signed token may only point at these CDNs. */
const ALLOWED_HOST =
  /(^|\.)(tiktok\.com|tiktokcdn\.com|tiktokcdn-us\.com|tiktokv\.com|ibyteimg\.com|fbcdn\.net|cdninstagram\.com)$/i;

const MIME: Record<string, string> = {
  mp4: 'video/mp4',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  jpg: 'image/jpeg',
  webp: 'image/webp',
};

const TYPE_EXT: Record<string, string> = {
  'video/mp4': 'mp4',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

function allowed(raw: string | undefined): boolean {
  if (!raw) return true;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && ALLOWED_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

const disposition = (inline: boolean, filename: string) =>
  `${inline ? 'inline' : 'attachment'}; filename="${filename.replace(/[^\w.-]/g, '_')}"`;

export const GET: APIRoute = async ({ url, clientAddress, request }) => {
  if (rateLimited(`dl:${clientAddress}`, 60)) return new Response('Too many requests', { status: 429 });

  const payload = readToken(url.searchParams.get('t') ?? '');
  if (!payload) return new Response('This download link has expired. Please fetch the video again.', { status: 410 });
  if (!allowed(payload.u) || !allowed(payload.a)) return new Response('Bad link', { status: 400 });

  const inline = payload.i || url.searchParams.get('inline') === '1';

  // High-resolution Facebook video: separate video and audio streams joined on the fly.
  if (payload.a) {
    try {
      const body = mergeStreams(payload.u, payload.a, payload.h?.['User-Agent'] ?? BROWSER_UA, request.signal);
      return new Response(body, {
        headers: {
          'Content-Type': 'video/mp4',
          'Content-Disposition': disposition(inline, payload.f),
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    } catch (err) {
      if (err instanceof MergeBusyError) {
        return new Response('Our HD server is busy. Please try again in a minute, or download the HD version.', { status: 503 });
      }
      console.error('merge failed to start', err);
      return new Response('This quality is unavailable right now. Please try the HD version.', { status: 500 });
    }
  }

  let upstream: Response;
  try {
    upstream = await fetchWithTimeout(payload.u, { headers: payload.h ?? {}, redirect: 'follow' }, 30000);
  } catch {
    return new Response('The file server did not respond. Please try again.', { status: 504 });
  }
  if (!upstream.ok || !upstream.body) {
    return new Response('This file is no longer available. Please fetch the video again.', { status: 502 });
  }

  // Some TikTok sounds are M4A rather than MP3, so prefer the CDN's type, but only when it
  // agrees on the kind of file (TikTok also labels plain MP3s as video/mp4).
  const upstreamType = upstream.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? '';
  const guessed = payload.f.split('.').pop() ?? '';
  const sameKind = MIME[guessed]?.split('/')[0] === upstreamType.split('/')[0];
  const ext = (sameKind && TYPE_EXT[upstreamType]) || guessed;
  const headers = new Headers({
    'Content-Type': MIME[ext] ?? (upstreamType || 'application/octet-stream'),
    'Content-Disposition': disposition(inline, payload.f.replace(/\.\w+$/, `.${ext}`)),
    'Cache-Control': inline ? 'private, max-age=3600' : 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  const length = upstream.headers.get('content-length');
  if (length) headers.set('Content-Length', length);

  return new Response(upstream.body, { status: 200, headers });
};
