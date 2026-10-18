export type Platform = 'tiktok' | 'facebook' | 'instagram';

export type MediaKind = 'video' | 'audio' | 'image';

/** A downloadable file as found upstream, before it is wrapped in a signed download token. */
export interface RawMedia {
  kind: MediaKind;
  /** Short label shown on the button, e.g. "720p · No watermark". */
  label: string;
  url: string;
  /** Separate audio track. When set, the server merges it with `url` (video only) into one MP4. */
  audioUrl?: string;
  ext: 'mp4' | 'mp3' | 'jpg' | 'webp' | 'm4a';
  /** Headers the CDN needs (TikTok wants its session cookies and a referer). */
  headers?: Record<string, string>;
  width?: number;
  height?: number;
  /** Extra hint under the button, e.g. codec compatibility. */
  note?: string;
}

export interface ExtractResult {
  platform: Platform;
  id: string;
  title: string;
  author?: string;
  thumbnail?: string;
  durationSec?: number;
  media: RawMedia[];
}

/** An error whose message is safe to show to the visitor. */
export class ExtractError extends Error {
  constructor(
    message: string,
    public status = 422,
  ) {
    super(message);
  }
}
