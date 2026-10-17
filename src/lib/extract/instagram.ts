import { BROWSER_UAS, fetchWithTimeout } from '../http';
import { ExtractError, type ExtractResult, type RawMedia } from './types';

const HOST_RE = /(^|\.)(instagram\.com|instagr\.am)$/i;
const CODE_RE = /\/(?:[\w.]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{5,40})/;

export function isInstagramUrl(url: URL): boolean {
  return HOST_RE.test(url.hostname);
}

interface Resource {
  src: string;
  config_width: number;
  config_height: number;
}
interface IgNode {
  __typename: 'GraphVideo' | 'GraphImage' | 'GraphSidecar';
  id: string;
  shortcode?: string;
  is_video?: boolean;
  video_url?: string;
  display_url?: string;
  display_resources?: Resource[];
  dimensions?: { width: number; height: number };
  video_duration?: number;
  owner?: { username?: string };
  edge_media_to_caption?: { edges?: { node?: { text?: string } }[] };
  edge_sidecar_to_children?: { edges?: { node: IgNode }[] };
}

/**
 * Public posts are read from Instagram's embed page, which works without logging in.
 * Its data is a JSON document stored as a string inside the page's bootstrap script.
 */
async function fetchEmbed(code: string): Promise<IgNode | undefined> {
  const start = Math.floor(Math.random() * BROWSER_UAS.length);
  for (let attempt = 0; attempt < 3; attempt++) {
    const ua = BROWSER_UAS[(start + attempt) % BROWSER_UAS.length];
    const res = await fetchWithTimeout(`https://www.instagram.com/p/${code}/embed/captioned/`, {
      headers: {
        'User-Agent': ua,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Sec-Fetch-Dest': 'iframe',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'cross-site',
      },
    });
    if (res.status === 404) return undefined;
    const html = await res.text();
    const raw = html.match(/"contextJSON":"((?:[^"\\]|\\.)*)"/)?.[1];
    if (!raw) continue;
    const ctx = JSON.parse(JSON.parse(`"${raw}"`) as string);
    if (ctx?.context?.copyright_blocked) {
      throw new ExtractError('This post is blocked for copyright reasons and cannot be downloaded.', 451);
    }
    return ctx?.gql_data?.shortcode_media ?? undefined;
  }
  return undefined;
}

function bestImage(node: IgNode): { url: string; width?: number; height?: number } | undefined {
  const best = [...(node.display_resources ?? [])].sort((a, b) => b.config_width - a.config_width)[0];
  if (best) return { url: best.src, width: best.config_width, height: best.config_height };
  return node.display_url ? { url: node.display_url, ...node.dimensions } : undefined;
}

function toMedia(node: IgNode, index: number, total: number): RawMedia | undefined {
  const suffix = total > 1 ? ` ${index + 1}` : '';
  const { width, height } = node.dimensions ?? {};
  if (node.is_video && node.video_url) {
    const p = width && height ? Math.min(width, height) : undefined;
    return {
      kind: 'video',
      label: total > 1 ? `Video${suffix}` : `${p ? `${p}p` : 'HD'} · MP4`,
      url: node.video_url,
      ext: 'mp4',
      width,
      height,
    };
  }
  const img = bestImage(node);
  return img ? { kind: 'image', label: `Photo${suffix}`, url: img.url, ext: 'jpg', width: img.width, height: img.height } : undefined;
}

export async function extractInstagram(input: URL): Promise<ExtractResult> {
  if (/\/stories\//.test(input.pathname)) {
    throw new ExtractError('Instagram Stories need a login to view, so they cannot be downloaded yet. Reels, videos and photo posts work.', 400);
  }
  const code = input.pathname.match(CODE_RE)?.[1];
  if (!code) throw new ExtractError('Paste a link to an Instagram post, Reel or video (instagram.com/p/… or /reel/…).');

  const node = await fetchEmbed(code);
  if (!node) {
    throw new ExtractError(
      'Instagram did not return this post. It may be private or deleted, or Instagram is busy. Please try again in a minute.',
      503,
    );
  }

  const children = node.edge_sidecar_to_children?.edges?.map((e) => e.node) ?? [];
  const items = children.length ? children : [node];
  const media = items.map((n, i) => toMedia(n, i, items.length)).filter((m): m is RawMedia => !!m);
  if (media.length === 0) throw new ExtractError('No downloadable files were found in this post.', 404);

  const caption = node.edge_media_to_caption?.edges?.[0]?.node?.text?.trim();
  return {
    platform: 'instagram',
    id: code,
    title: caption || 'Instagram post',
    author: node.owner?.username ? `@${node.owner.username}` : undefined,
    thumbnail: node.display_url,
    durationSec: node.video_duration ? Math.round(node.video_duration) : undefined,
    media,
  };
}
