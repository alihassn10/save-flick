import { BROWSER_UAS, cookieHeader, fetchWithTimeout, pageHeaders } from '../http';
import { ExtractError, type ExtractResult, type RawMedia } from './types';

const HOST_RE = /(^|\.)tiktok\.com$/i;
const ITEM_RE = /\/(?:video|photo|v)\/(\d{15,22})/;

export function isTikTokUrl(url: URL): boolean {
  return HOST_RE.test(url.hostname);
}

interface PlayAddr {
  UrlList?: string[];
  Width?: number;
  Height?: number;
}
interface BitrateInfo {
  GearName?: string;
  Bitrate?: number;
  CodecType?: string;
  PlayAddr?: PlayAddr;
}
interface ItemStruct {
  id: string;
  desc?: string;
  author?: { uniqueId?: string; nickname?: string };
  video?: {
    duration?: number;
    cover?: string;
    originCover?: string;
    playAddr?: string;
    downloadAddr?: string;
    height?: number;
    bitrateInfo?: BitrateInfo[];
  };
  music?: { title?: string; playUrl?: string };
  imagePost?: { images?: { imageURL?: { urlList?: string[] } }[] };
}

/** TikTok status codes we can explain to the visitor. */
const STATUS_MESSAGES: Record<number, string> = {
  10204: 'This TikTok was not found. It may have been deleted.',
  10216: 'This TikTok is private, so it cannot be downloaded.',
  10222: 'This account is private, so its videos cannot be downloaded.',
};

export async function extractTikTok(input: URL): Promise<ExtractResult> {
  const { res, html, json, ua } = await fetchVideoPage(input);

  const finalUrl = new URL(res.url);
  const id = finalUrl.pathname.match(ITEM_RE)?.[1] ?? input.pathname.match(ITEM_RE)?.[1];
  if (!id) throw new ExtractError('That does not look like a TikTok video link. Copy the link from the Share button.');
  if (!json) {
    console.error('tiktok: no rehydration data', res.status, html.length);
    throw new ExtractError('TikTok is busy right now. Please try again in a few seconds.', 503);
  }

  const detail = JSON.parse(json)?.__DEFAULT_SCOPE__?.['webapp.video-detail'];
  if (detail?.statusCode && detail.statusCode !== 0) {
    throw new ExtractError(STATUS_MESSAGES[detail.statusCode] ?? 'This TikTok is not available for download.', 404);
  }
  const item: ItemStruct | undefined = detail?.itemInfo?.itemStruct;
  if (!item) throw new ExtractError('This TikTok is not available for download.', 404);

  // The CDN rejects requests without the cookies TikTok set on the page response.
  const headers = { 'User-Agent': ua, Referer: 'https://www.tiktok.com/', Cookie: cookieHeader(res) };
  const media: RawMedia[] = [];

  const images = item.imagePost?.images ?? [];
  if (images.length > 0) {
    images.forEach((img, i) => {
      const list = img.imageURL?.urlList ?? [];
      const url = list.find((u) => /\.jpe?g/i.test(u)) ?? list[0];
      if (url) media.push({ kind: 'image', label: `Photo ${i + 1}`, url, ext: 'jpg', headers });
    });
  } else {
    const best = pickBestH264(item.video?.bitrateInfo ?? []);
    const noWatermark = best?.PlayAddr?.UrlList?.[0] ?? item.video?.playAddr;
    if (noWatermark) {
      const width = best?.PlayAddr?.Width;
      const height = best?.PlayAddr?.Height ?? item.video?.height;
      // "720p" means the short side, so portrait 720×1280 is 720p.
      const p = height ? Math.min(height, width ?? height) : undefined;
      media.push({
        kind: 'video',
        label: `${p ? `${p}p` : 'HD'} · No watermark`,
        url: noWatermark,
        ext: 'mp4',
        headers,
        width,
        height,
        note: 'H.264, plays on every device.',
      });
    }
    if (item.video?.downloadAddr) {
      media.push({ kind: 'video', label: 'With watermark', url: item.video.downloadAddr, ext: 'mp4', headers });
    }
  }

  if (item.music?.playUrl) {
    // Usually MP3; the download route corrects the extension when TikTok serves M4A.
    media.push({ kind: 'audio', label: 'Audio only', url: item.music.playUrl, ext: 'mp3', headers });
  }

  if (media.length === 0) throw new ExtractError('No downloadable files were found in this TikTok.', 404);

  return {
    platform: 'tiktok',
    id,
    title: item.desc?.trim() || `TikTok ${id}`,
    author: item.author?.uniqueId ? `@${item.author.uniqueId}` : undefined,
    thumbnail: item.video?.originCover || item.video?.cover,
    durationSec: item.video?.duration,
    media,
  };
}

const DATA_RE = /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/;

/**
 * TikTok's firewall sometimes answers with a small challenge page instead of the
 * video page, so retry with a different browser identity before giving up.
 * Short links (vm.tiktok.com, vt.tiktok.com, tiktok.com/t/...) redirect to the full URL.
 */
async function fetchVideoPage(input: URL) {
  // Photo posts only carry their data when requested under /video/.
  let target = input.href.replace('/photo/', '/video/');
  const start = Math.floor(Math.random() * BROWSER_UAS.length);
  let last!: { res: Response; html: string; json?: string; ua: string };
  for (let attempt = 0; attempt < 5; attempt++) {
    const ua = BROWSER_UAS[(start + attempt) % BROWSER_UAS.length];
    const res = await fetchWithTimeout(target, { headers: pageHeaders(ua), redirect: 'follow' });
    if (!res.ok && res.status !== 404) throw new ExtractError('TikTok did not respond. Please try again in a moment.', 502);
    const html = await res.text();
    last = { res, html, json: html.match(DATA_RE)?.[1], ua };
    if (last.json?.includes('"webapp.video-detail"')) return last;
    // A short link that resolved to a photo post: request it again under /video/.
    if (last.json && res.url.includes('/photo/')) target = res.url.replace('/photo/', '/video/');
  }
  return last;
}

/** Prefers H.264 (plays everywhere, unlike H.265) at the highest bitrate. */
function pickBestH264(list: BitrateInfo[]): BitrateInfo | undefined {
  const playable = list.filter((b) => b.PlayAddr?.UrlList?.length);
  const h264 = playable.filter((b) => b.CodecType?.startsWith('h264'));
  return (h264.length ? h264 : playable).sort((a, b) => (b.Bitrate ?? 0) - (a.Bitrate ?? 0))[0];
}
