# SongReviewWeb

My own place to share songs. I upload, friends open a link, listen in the browser and send feedback. No more sending heavy files on WhatsApp.

## Stack

### Phase 1 (current): Frontend UI with mock data
- React + TypeScript + Vite
- React Router (`react-router-dom`)
- TanStack Query (`@tanstack/react-query`)
- Lucide icons (`lucide-react`)
- Plain CSS with theme tokens (dark default, light, system)
- Typed mock service layer (swappable for the real API later)

### Phase 2 (in progress): Cloudflare + Backblaze B2 backend
- Cloudflare Workers (API and hosting, configured via `wrangler.jsonc` + `@cloudflare/vite-plugin@1.x`)
- Backblaze B2 private bucket via S3-compatible API (songs and cover images; no Cloudflare R2)
- Cloudflare D1 (database)

## Rules

- Songs are mostly WAV or FLAC. FLAC is preferred (lossless and smaller).
- Listeners don't log in. Only the admin does, from `/admin`.
- All songs show in the Songs page, except the ones marked hidden.
- During Phase 1, `/admin` has no real login and uses in-memory/session mock data only. It is not secured until the Worker exists.
- Hiding a nav item or route is not security. In Phase 2, the Worker must check admin access on every upload, edit, hide and delete request.
- Hiding a Download button is not security. In Phase 2, the Worker must enforce `allowDownload` on the server and never allow downloading hidden songs for non-admins.
- Listen stats endpoints must be admin-only. Track plays with an anonymous listener ID (no personal data) and validate play/completion thresholds server-side.
- Secrets stay in `.dev.vars` (local; template in `.dev.vars.example`) and Cloudflare Worker secrets (live). Never commit them and never expose `B2_*` keys to the frontend.

## Features

### V1: basic sharing

- [x] Left collapsible sidebar (drawer on mobile), persistent bottom player bar
- [x] Light, dark and system theme (dark default, saved in `localStorage`, no flash on load)
- [x] Songs page grouped by age: Recent (< 7 days), Older than a week (7–14 days), More than two weeks (> 14 days)
- [x] Song page (`/song/:id`) with large cover, title, description, play button and copy link
- [x] Admin page (`/admin`): drag-and-drop/picker upload (WAV/FLAC), edit, delete (with confirmation), hide and copy link
- [x] Bottom-right multi-upload popup with progress, cancel, retry, success state and minimise
- [x] Mobile friendly (from 360px width), keyboard accessible, loading/empty/error states
- [x] Admin login (Phase 2)
- [x] WhatsApp link preview with title and cover (Phase 2)
- [x] Optional static lyrics (D1 `0004_lyrics.sql`, plain text up to 10,000 chars, Devanagari & Roman, detail-only)
- [x] Browser audio caching service worker (`public/sw.js`, `200 MB` LRU, Range from cache, visibility check, buffering progress)

### V2

- [ ] Song versions (v1, v2, v3) with notes
- [ ] Comments with timestamps
- [ ] Bot protection (Cloudflare Turnstile)

### V3

- [x] Listen stats (Phase 2 — anonymous D1 totals & per-song stats, admin-only)
- [ ] Private links
- [ ] Waveform player

## Build order (V1)

Work in small parts. Test each part, commit, then move to the next.

### Phase 1: Frontend UI first (mock data)

Do not set up Cloudflare (Workers, R2, D1) during Phase 1.

- [x] **Part 1 — Setup, tokens & layout**: Remove Vite starter content, add libraries, CSS tokens/base styles, app shell with collapsible left sidebar ("Songs" top, "Admin" bottom, mobile drawer), and routing (`/`, `/song/:id`, lazy-loaded `/admin`).
- [x] **Part 2 — Theme**: Light, dark and system modes saved in `localStorage`, defaulting to dark, with an inline pre-paint script so there is no flash on load.
- [x] **Part 3 — Data layer & caching**: One typed `SongService` (`list`, `get`, `upload`, `update`, `delete`), mock implementation with simulated upload progress, generated placeholder covers, in-session playable audio for uploaded files (and generated placeholder tones for seed songs), cached with TanStack Query.
- [x] **Part 4 — Songs page & detail page**: Age-grouped song cards (`Recent`, `Older than a week`, `More than two weeks`, hiding empty sections) with lazy-loaded covers, plus `/song/:id` with large cover, title, description, play button and "Copy link".
- [x] **Part 5 — Persistent player bar**: Bottom bar that keeps playing across route changes with cover, title, previous, play/pause, next, seek, time and volume.
- [x] **Part 6 — Admin page & upload popup**: Code-split `/admin` (marked unsecured until backend exists) with upload form open by default (drag-and-drop/picker for WAV & FLAC, validation, optional description & cover), manage list (edit, hide, delete with confirmation, copy link), and Google Drive-style bottom-right multi-upload popup above the player bar.
- [x] **Part 7 — Accessibility, states & polish**: Verify loading, empty and error states, keyboard navigation, focus rings, reduced motion, and responsiveness down to 360px.

### Phase 2: Cloudflare backend & deploy (later)

Run one prompt at a time after Phase 1 UI is approved and complete.

#### [x] Step 1: Cloudflare setup

- [x] Added `@cloudflare/vite-plugin` (`^1.72.4` — supports Vite 8 and reads `wrangler.jsonc`, unlike v2.x which requires `cloudflare.config.ts`/`cf`) and `wrangler` (`^4.177.0`) so `npm run dev` (including `-- --host`) runs frontend and Worker together.
- [x] Added `worker/index.ts` with its own `tsconfig.worker.json` (no `any`) and generated `worker-configuration.d.ts` via `wrangler types`.
- [x] Added `wrangler.jsonc` with D1 binding `DB` (`songreview-db`, placeholder id), SPA routing (`single-page-application`), and `/api/*` handled first by the Worker.
- [x] No Cloudflare R2: storage uses a private Backblaze B2 bucket via its S3-compatible API (`B2_ENDPOINT`, `B2_BUCKET`, `B2_KEY_ID`, `B2_APP_KEY` in `.dev.vars`; empty template in `.dev.vars.example`). Keys are Worker-only and never exposed to the frontend.
- [x] Added `GET /api/health` returning `{ ok, d1, storage }` (`200` when both succeed, `500` otherwise, no internal error details; `storage` only checks that all four `B2_*` settings exist and are non-empty). Unknown `/api/*` routes return JSON `404`.
- [x] Added `.wrangler` and `.dev.vars` (plus `.dev.vars.*`, excluding `!.dev.vars.example`) to `.gitignore`.

#### [x] Step 2: Database and API

- [x] Added D1 migration `migrations/0001_init.sql` (`songs` and `versions` tables with foreign key, `UNIQUE (song_id, version_number)`, and indexes) and configured `migrations_dir` in `wrangler.jsonc`.
- [x] Implemented `worker/b2.ts` using `aws4fetch` to sign `GET`/`HEAD` requests to the private Backblaze B2 bucket over its S3-compatible API (keys stay Worker-only; safe key checks prevent path traversal).
- [x] Added Worker read endpoints in `worker/index.ts`:
  - `GET /api/songs` and `GET /api/songs/:id` return public songs (`hidden = 0`) joined with their latest `version_number` version. Client-supplied `includeHidden` is ignored; no storage keys, secrets, or internal error details are exposed.
  - `GET`/`HEAD /api/songs/:id/audio` streams from private B2 with `Range` / `If-Range` / `If-None-Match` support (`206`, `416`, `304`), `Accept-Ranges: bytes`, `ETag`, `audio/wav` or `audio/flac`, and `Cache-Control: public, max-age=300`.
  - `GET`/`HEAD /api/songs/:id/cover` streams custom covers from private B2 with validated image content types and `ETag` (`404` when absent or hidden).
  - `GET /api/songs/:id/download` returns `403` when `allow_download = 0`, `404` when hidden, otherwise streams with `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, and `Cache-Control: private, no-store`.
- [x] Added `src/services/apiSongService.ts` (for `list` and `get`) selected via `VITE_USE_API=true` in `src/services/songService.ts` (mock remains default until Step 3 uploads exist). Updated `src/utils/download.ts` to hit `/api/songs/:id/download` for API tracks. No UI changes.
- [x] Added local-only `scripts/seed-local.mjs` (reads `.dev.vars` at runtime without printing values, uploads a generated 4s WAV + PNG cover under `seed/`, and inserts 3 test songs / 4 versions into local D1 only).
- [x] Added D1 migration `migrations/0003_stats.sql` (`song_stats`, `song_listeners`, `listen_rate_limits` — zero IP addresses or personal data stored) and wired `POST /api/stats/listen` + admin-only `GET /api/admin/stats` (flushed once per listen with `keepalive: true`; errors never break playback).

#### [x] Step 3: Admin login and upload

- [x] Added D1 migration `migrations/0002_admin.sql` (`songs.cover_size_bytes`, `login_attempts`, `pending_uploads`) and updated `.dev.vars.example` with empty `ADMIN_PASSWORD=` and `SESSION_SECRET=` keys.
- [x] Implemented `worker/auth.ts` with constant-time HMAC-SHA256 password verification, HMAC-signed `HttpOnly; Secure; SameSite=Strict; Path=/` session cookie (24h expiry), D1-backed per-IP login rate limiting (`10` wrong attempts per IP → `5` minute lock, returning `429` with `Retry-After` even for correct passwords during the lock; successful login clears that IP's counter, and expired locks start a fresh count), and `Origin` / `Sec-Fetch-Site` enforcement on `/api/admin/*`.
- [x] Implemented zero-buffer streaming uploads through the Worker to private Backblaze B2 (`FixedLengthStream` + `TransformStream` byte ceiling + `aws4fetch` `UNSIGNED-PAYLOAD`):
  - `POST /api/admin/uploads` validates metadata, WAV/FLAC type, `<= 95 MB` audio, `<= 5 MB` cover (`JPEG/PNG/WebP/AVIF/GIF`), and `<= 9 GB` total storage (`SUM(versions.size_bytes) + SUM(songs.cover_size_bytes) + active pending uploads`).
  - `PUT /api/admin/uploads/:id/audio` & `/cover` stream raw bodies straight to B2 without buffering in Worker memory.
  - `POST /api/admin/uploads/:id/complete` saves `songs` + `versions` (`version_number = 1`) atomically; `DELETE /api/admin/uploads/:id` cleans up partial uploads on cancel/abort.
  - `GET /api/admin/songs` & `GET /api/admin/songs/:id` return hidden songs only with a verified admin session; authenticated admins can also preview hidden audio/cover.
  - `PATCH /api/admin/songs/:id`, `PUT /api/admin/songs/:id/cover`, and `DELETE /api/admin/songs/:id` handle edit, hide, download toggle, cover replacement, and full D1 + B2 deletion.
- [x] Switched `src/services/songService.ts` default to `apiSongService` (mock kept behind `VITE_USE_MOCK=true`), wired `XMLHttpRequest` real upload progress/cancel/retry into the existing upload popup, synced client limits in `src/utils/format.ts`, and added the `/admin` login gate + Logout button in `src/pages/AdminPage.tsx`.
- [x] Added `scripts/cleanup-seed.mjs` to remove `seed/` B2 files and `seed-demo-*` local D1 rows without printing `.dev.vars`.
- Workers Free plan notes: `100 MB` zone body limit leaves `~5 MB` headroom for `95 MB` raw uploads (no `formData`/multipart buffering), streaming keeps memory low under `128 MB`, and `Secure` cookies require `https://` in production or `http://localhost` / `127.0.0.1` locally (plain HTTP LAN IPs drop `Secure` cookies).
- Post-Step-3 UX & reliability fixes:
  - Fixed `PlayerContext` comparing relative `song.audioUrl` against absolute `audio.src` (which forced reloads/aborts on play/resume). Added automatic 1x retry + `Retry` buttons (player bar, expanded player, song page), separated `NotAllowedError` (`Tap to play`) and `AbortError` from real errors, set `decoding="sync"` on expanded cover art, and added sanitized server error logging (`status` + S3 `<Code>` only, zero secrets) in `worker/index.ts`.
  - Share links: song page copies `/song/:id`, expanded player copies `/song/:id?view=player` (opens directly in expanded player; closing lands cleanly on `/song/:id` without leaving the tab). Both load and try autoplay, showing a clear "Tap to play" button if blocked, and a friendly "Song unavailable" screen if hidden/deleted.
  - Admin login poster polish: show/hide password toggle, Motion shake on wrong password (respecting reduced motion), rotating funny `401` messages, and distinct `429` (with live `M:SS` countdown) and `5xx` error messages. No auth checks weakened.
  - Mobile performance & expanded player backdrop fix:
    - Split `currentTime` into `PlayerTimeContext` / `usePlayerTime()` so 4Hz `timeupdate` ticks only re-render `PlayerBar` and `ExpandedPlayer` (never `AppShell`, pages, or cards).
    - Replaced `.exp-player__surface`'s live `backdrop-filter` (which dropped out inside transformed/dragged ancestors on mobile, letting text bleed through) with solid opaque `var(--color-paper)` + a small blurred cover `<img>` under a near-opaque theme overlay (`0.72` dark / `0.78` light), hid mini/corner player while expanded, and locked scroll on both `html` and `body` (`overscroll-behavior`).
    - On mobile (`<= 48rem`) and low-power devices (`hardwareConcurrency <= 4` or `deviceMemory <= 4`), disabled live `backdrop-filter`, disabled full-screen `feTurbulence` grain overlay (`mix-blend-mode`), replaced JS-driven blurred gradient blobs with a static radial CSS wash, and enabled `content-visibility: auto` on `.songs-section`. Desktop look stays unchanged.
  - Media caching, loading states & cover compression:
    - Added deterministic `?v=` versions and D1-derived ETags (`cv-*` / `au-*`) for cover and audio URLs; public versioned covers send `public, max-age=31536000, immutable` and cache at the Cloudflare edge (`caches.default`) after the D1 visibility check; matching `If-None-Match` conditional requests return `304` directly from D1 without calling B2. Hidden/deleted/download-disabled checks always run before cache/304.
    - Added `CoverImage` shimmer placeholder, `isBuffering` spinner on play buttons (player bar, corner player, expanded player, song page, songs cards, About vinyl block), and client-side cover downscaling/compression (`src/utils/imageCompress.ts`, max `1024px`, WebP/JPEG fallback, skipping GIFs and small files) before upload.

#### [x] Step 4: Real listen stats

- [x] Added `migrations/0003_stats.sql` (`song_stats`, `song_listeners`, `listen_rate_limits` — stores SHA-256 hash of anonymous browser ID, zero IP addresses or personal data; cascades on song delete).
- [x] Added `POST /api/stats/listen`: validates `Origin`, skips counting while admin session cookie is active, rejects hidden/missing songs (`404`), ignores client booleans and computes play threshold (`min(30s, duration * 0.5)`), full listen (`>= 90%` unique heard), and average percent heard strictly on the server from D1 duration. Enforces per-`(song_id, listener_hash)` cooldown and hourly cap (`30`/hour per anonymous listener) without storing IPs.
- [x] Added protected `GET /api/admin/stats` returning per-song and total plays, unique listeners, full listens, and average percent heard.
- [x] Wired `src/services/apiSongService.ts` + `src/context/PlayerContext.tsx` (1 request per listen via `keepalive: true` on song end/switch/delete/`pagehide`; errors swallowed so playback never breaks) and updated the Admin stats badge (`Anonymous totals` in API mode, `Demo data from this browser` in mock mode).

#### [x] Step 5: Link previews (WhatsApp / Open Graph / Twitter)

- [x] Added default `1200×630` JPEG preview image at `public/og-default.jpg` (`~65 KB`, well under WhatsApp's `300 KB` limit, non-SVG) matching the poster palette.
- [x] Added generic Open Graph and Twitter card meta tags to `index.html` for `/` and all non-song routes (`https://songreviewweb.tabahi.workers.dev/` and `/og-default.jpg`).
- [x] Added `"binding": "ASSETS"` and `"run_worker_first": ["/api", "/api/*", "/song", "/song/*"]` in `wrangler.jsonc`, keeping `not_found_handling: "single-page-application"` intact for normal SPA routing.
- [x] Updated `worker/index.ts` to rewrite `/song/:id` (with or without `?view=player`) via `HTMLRewriter` with escaped `title`, `description`, `og:*`, and `twitter:*` tags (`music.song`, absolute versioned cover URL or `og-default.jpg`, and canonical page URL preserving `?view=player`).
- [x] Hidden, deleted, missing, or invalid song IDs always return unmodified `index.html` with generic site tags only (no admin bypass, no leaked song details).
- Live site URL: `https://songreviewweb.tabahi.workers.dev` (do not push or deploy automatically).

#### [x] Step 6: Optional static lyrics

- [x] Added D1 migration `migrations/0004_lyrics.sql` adding `lyrics TEXT NOT NULL DEFAULT ''` to `songs` and `pending_uploads` (server validates plain text, normalizes line endings, max `10,000` chars; `readJsonBody` raised to `128 KB` on upload/update so 10,000 Devanagari UTF-8 chars fit).
- [x] Split `SONG_LIST_SELECT` (omits `s.lyrics`) and `SONG_DETAIL_SELECT` (includes `s.lyrics`) in `worker/index.ts` so neither public nor admin songs lists ever load or return `lyrics`; hidden or deleted songs return `404` on public endpoints and never expose lyrics.
- [x] Added optional lyrics textarea with character counter (`10,000` max) to both the Admin upload form and the edit panel (fetched on demand per song when editing, with a `Clear lyrics` button and load-error safeguard so existing lyrics are never accidentally wiped).
- [x] Rendered plain-text lyrics (`white-space: pre-wrap`, Devanagari font fallback stack, `line-height: 1.75`, no HTML) under the details card on `/song/:id`, and in the expanded player (wide screens: scrollable side panel with `Lyrics` / `Up next` tabs; phones: `Lyrics` toggle button replacing the cover slot so playback controls stay visible). Hidden completely when a song has no lyrics.

#### [x] Step 7: Browser audio caching service worker & buffering indicator

- [x] Added audio-only `public/sw.js` (`srw-audio-v1`, `srw-audio-meta-v1`, and persistent `512 KB` chunks in IndexedDB `srw-audio-chunks-v1`), keyed strictly by versioned `/api/songs/:id/audio?v=<ver>` URLs. Never intercepts or caches `/api/admin/*`, `/api/songs`, `/api/songs/:id`, `/api/stats/*`, `/api/health`, `/download`, `/cover`, or HTML/JS/CSS; rejects `private`/`no-store`/non-audio/missing `Content-Length` responses.
- [x] Instant seeking during download (YouTube-style): fixed `512 KB` chunks are persisted non-blockingly as they arrive (if IndexedDB fails/is unavailable, streaming continues normally). Any forward or backward seek inside downloaded bytes serves `206` straight from local chunks via a `pull()`-backed `ReadableStream` with zero network request and zero false buffering state.
- [x] Seek-ahead & resume: seeks beyond downloaded bytes pass directly through as normal `Range` requests without canceling or restarting the main download. Interrupted downloads (pause, reload, tab hide, SW restart) restore the buffered line via `CACHE_GET_PROGRESS` and resume **only** the missing tail (`Range: bytes=<contiguousBytes>-` with `If-Range: <etag>`).
- [x] Worker `If-Range` fix: `handleStreamAudio` in `worker/index.ts` now evaluates `If-Range` against its own D1-derived ETag (`"au-<ver>"`) instead of forwarding the synthetic ETag to Backblaze B2; on resume, the SW verifies `206` `Content-Range` start, total length, `ETag`, and `content-type`, discarding mismatched partial chunks so two versions never mix.
- [x] Atomic promotion & combined `200 MB` LRU cap: songs count as fully cached only when every `512 KB` chunk is present and `blob.size === totalLength` (promoted to `srw-audio-v1`, then temp IDB chunks removed). Combined cap across complete + partial entries removes oldest first (`QuotaExceededError` retry fallback), and proactive eviction (`CACHE_DELETE_SONG`, `CACHE_SYNC_SONGS`, `404`) cleans both stores.
- [x] Runtime bypass & kill switch: playback errors through SW automatically retry directly with `?__nosw=1` (disabling SW for the rest of the session after 2 distinct failing songs). Disable completely in a future deploy via `VITE_DISABLE_AUDIO_SW=true` or `SW_DISABLED = true` in `public/sw.js` (unregisters worker and clears Cache Storage + IndexedDB).
- [x] Added `PlayerBufferContext` / `usePlayerBuffer()` combining native `<audio>` `buffered` ranges and monotonic SW byte progress (`loadedBytes`, `totalBytes`), suppressing false `"Buffering…"` on seeks inside loaded ranges, with buffered fills on `MiniSeekBar` and `ExpandedPlayer` plus `"Buffering 42% · 12.4 / 28.0 MB"` text.

## Run locally

```
npm install
npm run dev
```
