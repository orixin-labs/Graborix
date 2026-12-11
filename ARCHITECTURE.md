# Graborix System Architecture & Maintenance Guide

Graborix (`[https://graborix.orixinlabs.com](https://graborix.orixinlabs.com)`) is a serverless social media video downloader built by Orixin Labs using React, Vite, TypeScript, Tailwind CSS, Cloudflare Workers (with Static Assets and KV), and a Hugging Face fallback extraction engine.

## 1. High-Level Architecture

1. **Frontend (SPA + PWA)**: Built with Vite + React (`src/App.tsx`), served as static assets from `./dist`. Local download history is persisted in browser `localStorage` only.
2. **Edge API Layer (Cloudflare Worker)**: `src/worker.ts` acts as the single Worker entry point (`main = "src/worker.ts"` in `wrangler.toml`), intercepting all `/api/*` requests before static asset resolution.
3. **Fallback Extraction Engine (Hugging Face Space)**: Hosted at `[https://orixinlabs-graborix-engine.hf.space](https://orixinlabs-graborix-engine.hf.space)` and configured via the Cloudflare runtime variable `COBALT_FALLBACK_URL`. Used automatically when Cloudflare datacenter IPs are rate-limited, blocked, or timed out by upstream social platforms.
4. **State & Counters (Cloudflare KV)**: Bound as `GRABORIX_KV` in `wrangler.toml` to track global extraction and download counters via `/api/stats`.

## 2. Cloudflare Worker, Routing & Caching Logic

### `wrangler.toml` Rules (Critical)
- `main = "src/worker.ts"` routes worker execution through `src/worker.ts`.
- `[assets]` sets `directory = "./dist"`, `not_found_handling = "single-page-application"`, and **`run_worker_first = ["/api/*"]`**.
- **Never remove `run_worker_first = ["/api/*"]`**: Without this setting, Cloudflare serves `dist/index.html` (`text/html`) for `GET /api/stream` navigations and returns `405 Method Not Allowed` for `POST /api/extract`.
- **Never add `pages_build_output_dir`**: Deployment runs via `npx wrangler deploy`, which fails if Pages-specific config keys exist in `wrangler.toml`.

### Worker Endpoints (`src/worker.ts` -> `functions/api/*`)
- **`POST /api/extract` (`functions/api/extract.ts`)**: Accepts `{ "url": "..." }`, normalizes the platform, runs edge extraction first, falls back to `env.COBALT_FALLBACK_URL` when needed, and returns normalized `{ platform, title, author, caption, hashtags, thumbnail, options }`.
- **`GET /api/stream` (`functions/api/stream.ts`)**:
  - Proxies upstream CDN media streams (`fbcdn.net`, `cdninstagram.com`, `twimg.com`, `licdn.com`) with browser `User-Agent` and `Referer` headers.
  - Default mode attaches `Content-Disposition: attachment; filename="..."` so clicking a download button triggers a direct file download rather than opening a raw video tab.
  - Inline preview mode (`?inline=1`) omits `Content-Disposition: attachment` and serves image bytes directly so Meta CDN (`cdninstagram.com` / `fbcdn.net`) thumbnails render inside `<img>` tags without `Cross-Origin-Resource-Policy` blocks.
- **`GET / POST /api/stats` (`functions/api/stats.ts`)**: Reads and increments counters in `env.GRABORIX_KV`, falling back gracefully if KV is unavailable.

### Service Worker (`public/sw.js`)
- Always bypasses `/api/` routes (`if (url.pathname.startsWith('/api/')) return;`) so downloads and API calls are never intercepted by cache.
- Whenever files in `public/` are added, renamed, or deleted, update the precache asset array and bump the cache version string in `public/sw.js` so `Cache.addAll()` never fails on missing assets.

## 3. Hugging Face Fallback Engine Logic (`COBALT_FALLBACK_URL`)

- **Runtime Binding**: `COBALT_FALLBACK_URL` must be configured under **Runtime variables and secrets** in the Cloudflare Worker dashboard (not only Build variables) and forwarded inside `env` by `src/worker.ts`.
- **When Fallback Triggers**:
  1. Direct edge HTML/API fetch times out or returns HTTP 403/429/5xx due to Cloudflare datacenter ASN blocking.
  2. Edge parsing finds no progressive MP4 stream (for example, login-walled Instagram or X responses).
- **Cold Start Handling**: Free Hugging Face Spaces sleep after inactivity and take 25 to 45 seconds to wake up. `extract.ts` uses an extended timeout when calling `env.COBALT_FALLBACK_URL` and maps `tunnel`, `redirect`, and `picker` JSON responses into Graborix download options.
- **Cron Keep-Alive**: A Cloudflare Worker Cron Trigger (`0 */6 * * *` in `wrangler.toml`) pings `env.COBALT_FALLBACK_URL` every 6 hours via the `scheduled` handler in `src/worker.ts` to keep the Hugging Face Space warm and prevent the 48-hour inactivity sleep.

## 4. Platform-by-Platform Extraction Logic (`functions/api/extract.ts`)

1. **Facebook (`facebook.com`, `fb.watch`, `/reel/`, `/share/`)**:
   - Follows share/watch redirects and parses progressive HD (`720p`/`1080p`) and SD MP4 streams from page metadata/JSON, falling back to `COBALT_FALLBACK_URL` if edge HTML is login-walled.
2. **Instagram (`[instagram.com/p/](https://instagram.com/p/)`, `/reel/`, `/reels/`)**:
   - Attempts edge embed/metadata extraction first and falls back to `COBALT_FALLBACK_URL` when Meta blocks datacenter IPs. Cover thumbnails from `cdninstagram.com` are routed through `/api/stream?url=...&inline=1`.
3. **Threads (`threads.net` and `threads.com`, including `/share/{code}`)**:
   - **Step 1 (Share Redirect Resolution)**: `resolveThreadsUrl()` follows HTTP redirects and `<meta http-equiv="refresh">` tags using `facebookexternalhit/1.1` to resolve `/share/{code}` into the canonical `[https://www.threads.net/](https://www.threads.net/)@{user}/post/{shortcode}` URL.
   - **Step 2 (Normalization for `yt-dlp` Compatibility)**: Both `resolveThreadsUrl()` and the fallback URL passed to `COBALT_FALLBACK_URL` normalize `threads.com` → `threads.net` and strip tracking query parameters (`xmt`, `slof`) so the Hugging Face `yt-dlp` engine (which only supports `threads.net`) can process the URL.
   - **Step 3 (Shortcode to Numeric Media ID)**: Converts the Threads shortcode directly into the numeric `postID` via base64 alphabet decoding (`ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_`), avoiding reliance on blocked HTML scraping.
   - **Step 4 (GraphQL Query)**: Posts to `[https://www.threads.net/api/graphql](https://www.threads.net/api/graphql)` (and fallback `[threads.com/api/graphql](https://threads.com/api/graphql)`) with `X-IG-App-ID: 238260118697367`, `X-FB-LSD`, and `X-ASBD-ID: 129477` to extract `video_versions` (including multi-video carousels) and `image_versions2.candidates[0].url`.
   - **Step 5 (Thumbnail Proxy)**: Proxies the extracted cover image through `/api/stream?url=...&inline=1` so browser `<img>` previews load reliably.
   - **Step 6 (Fallback)**: Falls back to `COBALT_FALLBACK_URL` using the resolved canonical URL if GraphQL returns empty.
4. **X / Twitter (`x.com`, `twitter.com`, `t.co`)**:
   - Resolves `t.co` short links, queries public syndication/media endpoints for MP4 variants, and falls back to `COBALT_FALLBACK_URL` when blocked.
5. **LinkedIn (`[linkedin.com/posts/](https://linkedin.com/posts/)`, `/feed/update/`)**:
   - Parses public post HTML/JSON `data-sources` MP4 URLs and falls back to `COBALT_FALLBACK_URL` if needed.
6. **Vimeo (`[vimeo.com/](https://vimeo.com/){id}` - Backend Retained, Hidden from UI/SEO)**:
   - `extractVimeo` remains implemented in `functions/api/extract.ts` (fetching `[vimeo.com/api/oembed.json](https://vimeo.com/api/oembed.json)` for privacy hashes `?h=` and parsing `player.vimeo.com` `playerConfig` / `config_url` progressive MP4s).
   - Vimeo is intentionally hidden from the frontend UI, FAQ, `index.html` SEO metadata, and `public/llms.txt` because Cloudflare datacenter IPs receive 403 blocks from Vimeo and the Hugging Face Cobalt instance does not support Vimeo. Do not re-enable Vimeo in the UI until a residential proxy or dedicated Vimeo solver is connected.