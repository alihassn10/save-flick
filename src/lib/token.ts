import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Download links are signed so /api/download only ever fetches files our extractor
 * found. Without this it would be an open proxy anyone could abuse.
 */
const SECRET = process.env.DOWNLOAD_SECRET || randomBytes(32).toString('hex');
const TTL_MS = 60 * 60 * 1000;

export interface DownloadPayload {
  /** Upstream file URL. */
  u: string;
  /** Separate audio URL to merge with `u` (video only). */
  a?: string;
  /** Headers to send upstream. */
  h?: Record<string, string>;
  /** File name for Content-Disposition. */
  f: string;
  /** Serve inline (thumbnails) instead of as an attachment. */
  i?: boolean;
  /** Expiry, epoch ms. */
  e: number;
}

function sign(data: string): string {
  return createHmac('sha256', SECRET).update(data).digest('base64url');
}

export function createToken(p: Omit<DownloadPayload, 'e'>): string {
  const data = Buffer.from(JSON.stringify({ ...p, e: Date.now() + TTL_MS })).toString('base64url');
  return `${data}.${sign(data)}`;
}

export function readToken(token: string): DownloadPayload | null {
  const [data, sig] = token.split('.');
  if (!data || !sig) return null;
  const expected = Buffer.from(sign(data));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString()) as DownloadPayload;
    return payload.e > Date.now() ? payload : null;
  } catch {
    return null;
  }
}
