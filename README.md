# BestBondageVideos Nuvio Addon

A Node.js + Express + MongoDB starter for a remote addon that speaks the Stremio addon protocol used by Nuvio.

## Current capabilities

- `GET /manifest.json` — addon manifest.
- `GET /catalog/movie/bbv-videos.json` — MongoDB-backed catalog.
- `GET /meta/movie/:id.json` — item metadata.
- `GET /stream/movie/:id.json` — returns no streams until the authorized stream adapter is explicitly enabled and configured.
- `POST /admin/sync` — basic same-origin HTML listing/detail import, protected by `x-sync-key`.
- Render Blueprint and Dockerfile included.

## Important: site-specific adapter is not yet verified

The public website could not be inspected from the build environment, so this repository uses conservative generic HTML extraction. Before running imports, inspect the website's actual markup and adjust selectors, pagination, category parsing, and canonical ID rules in `src/scraper.js`. Do not assume that generic link/image detection accurately identifies video cards.

Stream extraction is deliberately not implemented. Add an adapter only for delivery URLs and media hosts the operator has explicitly authorized. This project does not bypass logins, paywalls, DRM, anti-bot systems, or access controls. Keep `ENABLE_STREAMS=false` until that adapter is reviewed and tested.

## Local setup

Requirements: Node.js 20+

```bash
cp .env.example .env
npm install
npm start
```

Set `MONGODB_URI`, `MONGODB_DB`, `BASE_URL`, and a long random `SYNC_API_KEY` in `.env`.

## Run a catalog sync

```bash
curl -X POST http://localhost:10000/admin/sync \
  -H 'content-type: application/json' \
  -H 'x-sync-key: YOUR_SYNC_API_KEY' \
  -d '{"url":"https://bestbondagevideos.com/"}'
```

The importer only fetches HTTP(S) pages on the configured source host. Review the site's terms, robots policy, permission scope, and request rate before repeated imports. Add pagination and rate limiting before a production sync.

## Deploy on Render

1. Push this repository to GitHub.
2. In Render, create a Blueprint from the repository (or create a Node Web Service).
3. Configure `MONGODB_URI` as a secret environment variable. Set `MONGODB_DB`, `SOURCE_BASE_URL`, and `SYNC_API_KEY`.
4. Wait for deployment, then check `/health` and `/manifest.json`.
5. Install `https://YOUR-SERVICE.onrender.com/manifest.json` in Nuvio.

Render Free services sleep when idle and may take time to wake. Do not rely on a free instance for continuous or high-volume streaming.

## MongoDB

The application creates a `videos` collection and indexes `id` (unique), text search, and category/update date. Catalog documents include `id`, `title`, `description`, `poster`, `category`, `sourceUrl`, `active`, and optional `authorizedStreams`.

## Orchestra

“Orchestr” needs a precise product URL/name before integration. This app currently does not depend on it; MongoDB and Render are sufficient for the first remote-addon prototype.

## License

Add a license only after confirming what source code and site data may be redistributed.
