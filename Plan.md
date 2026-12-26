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
- [ ] Admin login (Phase 2)
- [ ] WhatsApp link preview with title and cover (Phase 2)

### V2

- [ ] Song versions (v1, v2, v3) with notes
- [ ] Comments with timestamps
- [ ] Bot protection (Cloudflare Turnstile)

### V3

- [ ] Play count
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

#### [ ] Step 2: Database and API

```
Read Plan.md. Do Phase 2, Step 2 only:
- D1 migration with a songs table and a versions table (one song has many versions). Song has title, description, cover key, hidden flag and allow_download flag (default true). Version has number, audio key, notes and created date.
- API to list songs and get one song. Hidden songs must not be returned or playable for non-admins.
- Visibility of hidden songs must be decided from the verified admin session on the server, never from a client flag (such as `includeHidden`).
- Download endpoint must enforce `allow_download` on the server and must reject downloads for hidden songs from non-admins.
- Listen stats storage in D1: add a `listen_events` table (`id`, `song_id`, `listener_id` anonymous random UUID or hashed token, `counted_play`, `counted_full_listen`, `percent_heard`, `created_at`) or aggregated `song_stats` table (`song_id`, `total_plays`, `full_listens`, `percent_sum`, `session_count`) plus unique `(song_id, listener_id)` pairs so the Worker computes unique listeners, total plays (after 30s or 50% of duration, whichever is shorter), full listens (at least 90% actually heard, ignoring seeks), and average percent heard. Serve stats only from protected admin routes.
- Audio and cover streaming from the private Backblaze B2 bucket (S3-compatible API) through the Worker, with Range request support for seeking. Set correct content types for WAV and FLAC. Never expose B2 credentials to the frontend.
- Swap the mock SongService implementation for the real API client without changing UI code.
```

#### [ ] Step 3: Admin login and upload

```
Read Plan.md. Do Phase 2, Step 3 only:
- /admin login with a password from a secret, using a signed HttpOnly cookie. Rate limit wrong attempts.
- Upload files directly to the private Backblaze B2 bucket with S3-compatible presigned URLs. Validate type and size.
- Presigned URLs need B2 application key credentials (B2_ENDPOINT, B2_BUCKET, B2_KEY_ID, B2_APP_KEY) and bucket CORS rules, so tell me exactly what to set up.
- Protect every admin API route on the Worker (upload, edit, hide, delete).
```

#### [ ] Step 4: WhatsApp preview and deploy

```
Read Plan.md. Do Phase 2, Step 4 only:
- Worker adds Open Graph tags (title, cover) for /song/:id. Hidden songs must not leak details.
- Give me the deploy steps: create D1, configure Backblaze B2 bucket and CORS, run migrations, set Worker secrets (including B2_*), deploy.
```

## Run locally

```
npm install
npm run dev
```
