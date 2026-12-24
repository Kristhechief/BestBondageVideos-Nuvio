# BestBondageVideos Nuvio Addon

A Node.js + Express + MongoDB addon for Nuvio that speaks the Stremio addon protocol.

## What it does

- Adds one catalogue for every category (`/category/<slug>/`) and every tag (`/tag/<slug>/`) on the site.
- Scans listing pages 1 and 2 of each catalogue (`MAX_PAGES_PER_CATALOGUE`, default `2`).
- Reads each video page and saves its VOE embed link.
- Resolves the VOE embed page to a direct HLS (`.m3u8`) or MP4 URL at stream time, so Nuvio plays the video in its own player.

## Routes

- `GET /manifest.json` — addon manifest with all category and tag catalogues.
- `GET /catalog/movie/<catalogueId>.json?skip=0` — catalogue items (100 per page).
- `GET /meta/movie/:id.json` — item metadata.
- `GET /stream/movie/:id.json` — direct VOE HLS/MP4 streams with playback headers.
- `POST /admin/sync` — run a full catalogue sync, protected by `x-sync-key`.
- `GET /admin/sync-status` — last sync state, protected by `x-sync-key`.

Catalogue ids: categories use `bbv-cat-<slug>` and tags use `bbv-<slug>`.

## Local setup

Requirements: Node.js 20+

```bash
cp .env.example .env
npm install
npm start
```

Set `MONGODB_URI`, `MONGODB_DB`, `BASE_URL`, and a long random `SYNC_API_KEY` in `.env`.

## Run a catalogue sync

```bash
curl -X POST http://localhost:10000/admin/sync \
  -H 'content-type: application/json' \
  -H 'x-sync-key: YOUR_SYNC_API_KEY'
```

The sync runs automatically when a catalogue is requested and the last sync is older than `CATALOG_REFRESH_MINUTES` (default 30).

## Settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `SOURCE_BASE_URL` | `https://bestbondagevideos.com` | Source site |
| `MAX_PAGES_PER_CATALOGUE` | `2` | Listing pages scanned per category/tag |
| `MAX_DETAILS_PER_SYNC` | `2000` | Video pages read per sync |
| `DETAIL_CONCURRENCY` | `5` | Parallel detail fetches |
| `CATALOG_REFRESH_MINUTES` | `30` | Catalogue refresh interval |
| `ENABLE_STREAMS` | `true` | Set to `false` to return no streams |

## Deploy on Render

1. Push this repository to GitHub.
2. In Render, create a Blueprint from the repository (or create a Node Web Service).
3. Configure `MONGODB_URI` as a secret environment variable. Set `MONGODB_DB`, `SOURCE_BASE_URL`, and `SYNC_API_KEY`.
4. Wait for deployment, then check `/health` and `/manifest.json`.
5. Install `https://YOUR-SERVICE.onrender.com/manifest.json` in Nuvio.

Render Free services sleep when idle and may take time to wake. Do not rely on a free instance for continuous or high-volume streaming.

## Notes

Nuvio plugins only return streams for a TMDB/IMDb id, so they cannot provide browsable catalogues. This project stays a Stremio-protocol addon, which Nuvio supports for catalogues and streams.

This addon does not bypass logins, paywalls, DRM, or access controls. It only reads public pages. Keep the request rate low.

## License

Add a license only after confirming what source code and site data may be redistributed.
