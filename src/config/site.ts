export const SITE = {
  /** Short brand, used in body text and the logo. */
  name: 'Save Flick',
  /** Brand with the target keyword, used in titles, share tags, schema and the app name. */
  fullName: 'Save Flick Video Downloader',
  url: 'https://saveflick.com',
  domain: 'saveflick.com',
  tagline: 'Download Facebook, Instagram & TikTok videos in HD',
  contactEmail: 'hello@saveflick.com',
} as const;

export type PlatformKey = 'facebook' | 'instagram' | 'tiktok';

export interface ToolLink {
  href: string;
  label: string;
  short: string;
  platform: PlatformKey;
}

export const TOOLS: ToolLink[] = [
  { href: '/facebook-video-downloader', label: 'Facebook Video Downloader', short: 'Facebook', platform: 'facebook' },
  { href: '/facebook-reels-downloader', label: 'Facebook Reels Downloader', short: 'FB Reels', platform: 'facebook' },
  { href: '/instagram-reels-downloader', label: 'Instagram Reels Downloader', short: 'Instagram Reels', platform: 'instagram' },
  { href: '/instagram-video-downloader', label: 'Instagram Video Downloader', short: 'Instagram Video', platform: 'instagram' },
  { href: '/instagram-photo-downloader', label: 'Instagram Photo Downloader', short: 'Instagram Photos', platform: 'instagram' },
  { href: '/tiktok-downloader', label: 'TikTok Video Downloader', short: 'TikTok', platform: 'tiktok' },
  { href: '/tiktok-mp3-downloader', label: 'TikTok MP3 Downloader', short: 'TikTok MP3', platform: 'tiktok' },
  { href: '/tiktok-slideshow-downloader', label: 'TikTok Slideshow Downloader', short: 'TikTok Photos', platform: 'tiktok' },
];

export const PLATFORM_NAMES: Record<PlatformKey, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  tiktok: 'TikTok',
};
