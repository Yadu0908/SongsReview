# SongReviewWeb

My own place to share songs. I upload, friends open a link, listen in the browser and send feedback. No more sending heavy files on WhatsApp.

## Stack

- React + TypeScript + Vite
- Cloudflare Workers (API and hosting)
- Cloudflare R2 (songs and cover images)
- Cloudflare D1 (database)

## Rules

- Songs are mostly WAV or FLAC. FLAC is preferred (lossless and smaller).
- Listeners don't log in. Only the admin does, from `/admin`.
- Same UI for everyone. The admin just gets an extra Manage tab.
- All songs show in the Songs tab, except the ones marked hidden.
- Hiding a tab is not security. The Worker must check admin access on every upload, edit and delete request.
- Secrets stay in `.dev.vars` (local) and Cloudflare secrets (live). Never commit them.

## Features

### V1: basic sharing

- [ ] Admin login
- [ ] Upload WAV/FLAC with title and cover, with a progress bar
- [ ] Edit, delete, hide and copy link
- [ ] Songs list
- [ ] Song page with player (play, pause, seek, volume)
- [ ] Mobile friendly
- [ ] WhatsApp link preview with title and cover

### V2

- [ ] Song versions (v1, v2, v3) with notes
- [ ] Comments with timestamps
- [ ] Bot protection (Cloudflare Turnstile)

### V3

- [ ] Play count
- [ ] Private links
- [ ] Waveform player

## Build steps (V1)

Run one prompt at a time. Test it, commit, then move to the next.

### [ ] Step 1: Setup

```
Read README.md. Do step 1 only, setup:
- Add a Cloudflare Worker (TypeScript) using the Cloudflare Vite plugin, so one dev command runs frontend and API.
- Add wrangler config with an R2 binding (BUCKET) and a D1 binding (DB).
- Add GET /api/health that checks both bindings work locally.
- Add .dev.vars to .gitignore.
Check current Cloudflare docs first. At the end, list the commands I need to run.
```

### [ ] Step 2: Database and API

```
Read README.md. Do step 2 only:
- D1 migration with a songs table and a versions table (one song has many versions). Song has title, cover key and hidden flag. Version has number, audio key, notes and created date.
- API to list songs and get one song. Hidden songs must not be returned or playable for non-admins.
- Audio and cover streaming from R2 through the Worker, with Range request support for seeking. Set correct content types for WAV and FLAC.
```

### [ ] Step 3: Admin login and upload

```
Read README.md. Do step 3 only:
- /admin login with a password from a secret, using a signed HttpOnly cookie. Rate limit wrong attempts.
- Manage tab: upload, edit, delete, hide, copy link, progress bar.
- Upload files directly to R2 with presigned URLs. Validate type and size.
- Presigned URLs need real R2 credentials and bucket CORS, so tell me exactly what to set up.
- Protect every admin API route on the Worker.
```

### [ ] Step 4: Songs list and player

```
Read README.md. Do step 4 only:
- Songs tab with cover and title.
- /song/:id page with play, pause, seek and volume.
- Clean, mobile first UI. Handle loading, empty and error states.
```

### [ ] Step 5: WhatsApp preview and deploy

```
Read README.md. Do step 5 only:
- Worker adds Open Graph tags (title, cover) for /song/:id. Hidden songs must not leak details.
- Give me the deploy steps: create R2 and D1, run migrations, set secrets, deploy.
```

## Run locally

```
npm install
npm run dev
```
