import { fetchWithTimeout } from './http';

/** Size of a remote file in bytes, or undefined if the CDN won't say within the timeout. */
export async function remoteSize(url: string, headers: Record<string, string> = {}): Promise<number | undefined> {
  try {
    // A one-byte range request works on CDNs that reject HEAD; the total is in Content-Range.
    const res = await fetchWithTimeout(url, { headers: { ...headers, Range: 'bytes=0-0' } }, 4000);
    const total = res.headers.get('content-range')?.match(/\/(\d+)$/)?.[1] ?? (res.status === 200 ? res.headers.get('content-length') : null);
    await res.body?.cancel();
    const n = Number(total);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  } catch {
    return undefined;
  }
}
