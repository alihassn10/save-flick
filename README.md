# Save Flick (saveflick.com)

Free downloader for Facebook, Instagram and TikTok. Astro 7 with server API routes (Node adapter, standalone),
Tailwind CSS 4, and a design system from `DESIGN.md`.

## Develop

```bash
npm install
npx astro dev --background   # http://localhost:4321  (astro dev stop | status | logs)
npx astro check
npm run build
```

## Production

```bash
npm run build
PORT=3000 HOST=0.0.0.0 DOWNLOAD_SECRET=<long random string> node dist/server/entry.mjs
```

This needs a Node 22+ server (VPS, Railway, Render, Fly.io…). It can't be hosted as a static site, because `/api/*`
runs on the server. `ffmpeg-static` ships the ffmpeg binary used for Facebook 1080p+ merging. Install on the
target OS (`npm ci` on the server), don't copy `node_modules` from Windows.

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
  - `instagram.ts`: reads the logged-out embed page `instagram.com/p/{code}/embed/captioned/`. Its data is a JSON
    string (`contextJSON`) inside the bootstrap script, decoded with two `JSON.parse` calls. Handles reels,
    videos, photos and carousels (`edge_sidecar_to_children`). Stories need login and are rejected with a message.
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
