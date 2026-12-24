# BestBondageVideos Nuvio Addon

A Node.js + Express + MongoDB addon for Nuvio. It uses the Stremio addon protocol, so Nuvio can show its catalogues and play its streams.

Nuvio plugins only return streams for a TMDB/IMDb id, so they cannot show catalogues. This is why the project is a Stremio-protocol addon.

## What it does

- Reads `/tags/` on the site and makes one catalogue for every tag.
- New tags on the site are added on the next refresh. No code change is needed.
- Scans listing pages 1 and 2 of every tag. New uploads show first.
- Saves each video's title, image, description, and VOE embed link in MongoDB.
- Opens the VOE embed page at stream time and returns a direct HLS (`.m3u8`) or MP4 link, so Nuvio plays the video in its own player.
- Refreshes by itself every 15 minutes while the server is awake. It also starts a refresh when a catalogue is requested and the last scan is older than 15 minutes.

## Routes

| Route | Purpose |
| --- | --- |
| `GET /manifest.json` | Addon manifest with all tag catalogues |
| `GET /catalog/movie/<tagId>.json?skip=0` | Catalogue items, 100 per page |
| `GET /meta/movie/:id.json` | One video's details |
| `GET /stream/movie/:id.json` | Direct HLS/MP4 streams with playback headers |
| `POST /admin/sync` | Run a full sync now (needs `x-sync-key`) |
| `GET /admin/sync-status` | Last sync state (needs `x-sync-key`) |
| `GET /health` | Health check |

Catalogue ids look like `bbv-tag-hogtie` (tag slug from the site).
Video ids look like `bbv:<hash>`.
Streaming ids look like `bbv:...`; the addon uses `bbv:` as its id prefix. Catalogues use `bbv-tag-<slug>`.

## Local setup

Needs Node.js 20+ and a MongoDB database.

```bash
cp .env.example .env
# set MONGODB_URI and SYNC_API_KEY in .env
npm install
npm run sync     # first full scan
npm start
```

Open `http://localhost:10000/manifest.json`.

Command line helpers:

```bash
npm run tags   # list tags found on the site
npm run sync   # scan all tags now
```

## Deploy on Render

1. Push this repository to GitHub.
2. In Render, choose **New → Blueprint** and pick the repository. `render.yaml` creates the web service.
3. Set `MONGODB_URI` to your MongoDB Atlas connection string. Set `MONGODB_DB` if you want another database name.
4. Set `SYNC_API_KEY` if Render does not generate one, or copy the generated value.
5. After deploy, check `/health` and `/manifest.json`.
6. In Nuvio, add `https://YOUR-SERVICE.onrender.com/manifest.json` as an addon.

### Keep it updated on the Render free plan

Free Render web services sleep when idle. While the service is awake, it scans again every 15 minutes. When it wakes up, it scans again.

For updates while it sleeps, use an outside timer:

- Create a cron job on Render (paid plan) or on a free cron site such as cron-job.org.
- Send `POST https://YOUR-SERVICE.onrender.com/admin/sync` every 15 minutes.
- Add the header `x-sync-key: YOUR_SYNC_API_KEY`.

The first request may take some seconds if the service is waking up. The sync request waits until the scan ends.

## Settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | — | MongoDB connection string (required) |
| `MONGODB_DB` | `bestbondagevideos` | Database name |
| `SOURCE_BASE_URL` | `https://bestbondagevideos.com` | Source site |
| `MAX_PAGES_PER_CATALOGUE` | `2` | Listing pages scanned per tag |
| `SYNC_INTERVAL_MINUTES` | `15` | Time between automatic scans |
| `TAGS_REFRESH_MINUTES` | `60` | Time between tag list refreshes |
| `DETAIL_CONCURRENCY` | `5` | Parallel detail page fetches |
| `ENABLE_STREAMS` | `true` | Set to `false` to return no streams |
| `SYNC_API_KEY` | — | Key for admin routes |

## Notes

- The addon only reads public pages. It does not bypass logins, paywalls, DRM, or access controls. Keep the request rate low.
- Only new videos cost a detail page fetch. Found videos only get new tag links added, so later syncs are fast.
- Stream links expire after about 4 hours. They are cached in memory for 45 minutes only and made again when needed.
