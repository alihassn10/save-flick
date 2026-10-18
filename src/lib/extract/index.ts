import { BLOCKED_IDS } from '../../config/blocklist';
import { extractFacebook, isFacebookUrl } from './facebook';
import { extractInstagram, isInstagramUrl } from './instagram';
import { extractTikTok, isTikTokUrl } from './tiktok';
import { ExtractError, type ExtractResult } from './types';

export { ExtractError } from './types';
export type { ExtractResult, Platform, RawMedia } from './types';

const SUPPORTED = 'Paste a Facebook, Instagram or TikTok link.';

/** Pulls the first URL out of whatever was pasted (share sheets often add text around it). */
export function parseInputUrl(raw: string): URL {
  const match = raw
    .trim()
    .match(/https?:\/\/[^\s"'<>]+|(?:www\.|m\.|vm\.|vt\.)?(?:tiktok\.com|facebook\.com|fb\.watch|instagram\.com)\/[^\s"'<>]*/i);
  if (!match) throw new ExtractError(`That doesn't look like a link. ${SUPPORTED}`, 400);
  const text = /^https?:\/\//i.test(match[0]) ? match[0] : `https://${match[0]}`;
  try {
    const url = new URL(text);
    url.protocol = 'https:';
    return url;
  } catch {
    throw new ExtractError('That link is not valid. Please copy it again from the app.', 400);
  }
}

export async function extract(raw: string): Promise<ExtractResult> {
  const result = await extractUnchecked(parseInputUrl(raw));
  if (BLOCKED_IDS.has(result.id)) {
    throw new ExtractError('This content has been removed from our service at the request of the copyright owner.', 451);
  }
  return result;
}

async function extractUnchecked(url: URL): Promise<ExtractResult> {
  if (isTikTokUrl(url)) return extractTikTok(url);
  if (isFacebookUrl(url)) return extractFacebook(url);
  if (isInstagramUrl(url)) return extractInstagram(url);
  throw new ExtractError(`This site isn't supported yet. ${SUPPORTED}`, 400);
}
