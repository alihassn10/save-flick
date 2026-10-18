# Save Flick (saveflick.com)

Free downloader for Facebook, Instagram and TikTok. Astro 7 with server API routes (Vercel adapter),
Tailwind CSS 4, and a design system from `DESIGN.md`.

## Develop

```bash
npm install
npx astro dev --background   # http://localhost:4321  (astro dev stop | status | logs)
npx astro check
npm run build
```

## Production (Vercel)

Import the Git repo in the Vercel dashboard (framework preset: Astro) or run `vercel deploy`. Pages are served as
static files and `/api/*` runs as one Node function (`maxDuration` 300s, response streaming).

- Set `DOWNLOAD_SECRET` in Project → Settings → Environment Variables before the first deploy.
- Let Vercel build it. Don't `vercel deploy --prebuilt` from Windows: the function would ship `ffmpeg.exe`.
- `ffmpeg-static` downloads ffmpeg in an install script, approved under `allowScripts` in `package.json` for npm 11+.
  If you bump its version, run `npm install-scripts approve ffmpeg-static` again.
- Rate limits are in memory, so on Vercel they are per function instance and only a rough guard.

| Env var | Purpose |
|---|---|
| `DOWNLOAD_SECRET` | Signs download links. **Required in production.** Without it a random key is generated on each start, so links break after a restart and differ between instances. |
| `PUBLIC_ADS` | `on` renders the reserved ad slots (`src/components/AdSlot.astro`). Paste ad unit code there. |
| `MAX_MERGES` | Max simultaneous Facebook HD merges (default 4). |

## Structure

- `src/config/site.ts`: name, domain, contact email, tool list.
- `src/config/blocklist.ts`: post/video IDs blocked after DMCA requests.
- `src/lib/extract/`: one extractor per platform. **This is what you fix when a platform changes its pages.**
  - `tiktok.ts`: reads `__UNIVERSAL_DATA_FOR_REHYDRATION__`. The no-watermark file is the best H.264
    `bitrateInfo` stream, and `downloadAddr` is the watermarked one. Slideshows come from `imagePost.images`; `/photo/` links are
    requested as `/video/` because only that returns data. The CDN needs the page's cookies, so files are proxied.
    TikTok's firewall sometimes returns a challenge page, so the extractor rotates user agents and retries.
  - `facebook.ts`: `browser_native_hd_url` / `browser_native_sd_url` (progressive, up to 720p) plus the page's DASH
    manifest (`dash.ts`). Streams ≥1080p (usually AV1) are offered as merged downloads. Matches are taken
    near the requested video ID because pages embed other videos too.
  - `instagram.ts`: reads the logged-out post page `instagram.com/p/{code}/`. The media is the Relay prefetch
    `xig_polaris_media.if_not_gated_logged_out` inside an `application/json` script tag (`video_versions` for
    progressive MP4s with sound, `image_versions2` for photos, `carousel_media` for carousels). The old
    `/embed/captioned/` page stopped returning post data in October 2026. Stories need login and are rejected.
- `src/lib/merge.ts`: ffmpeg `-c copy` of DASH video + audio into fragmented MP4, streamed to the visitor.
  It has a concurrency cap, a timeout and kills the process when the client disconnects.
- `src/lib/token.ts`: HMAC-signed, 1-hour download tokens, so `/api/download` is not an open proxy.
  `/api/download` also enforces a CDN host allowlist.
- `src/pages/api/extract.ts`: link → file list (with sizes). `src/pages/api/download.ts`: streaming proxy or merge.
- `public/manifest.webmanifest` + `public/sw.js`: installable PWA with a Web Share Target (`/?url=` / `?text=`).

## Known risks

- **Instagram rate-limits by IP.** After a burst of requests the embed page stops containing post data for a while.
  In production, route Instagram (and if needed TikTok and Facebook) page fetches through rotating residential proxies.
- Datacenter IPs are blocked more often than home IPs.
- Platforms change their markup without notice, so check the extractors weekly.
