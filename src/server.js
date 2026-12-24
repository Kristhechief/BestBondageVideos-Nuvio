import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import { createHash } from 'node:crypto';
import { getDb } from './db.js';
import {
  fetchPage,
  parseListing,
  parseDetail,
  findNextPageUrl,
  resolveVoeSources,
  CATALOGUES
} from './scraper.js';

const app = express();
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '1mb' }));
app.disable('x-powered-by');

const PORT = Number(process.env.PORT || 10000);
const SOURCE_BASE_URL = (
  process.env.SOURCE_BASE_URL || 'https://bestbondagevideos.com'
).replace(/\/$/, '');

// Pages 1 and 2 of every category and tag are scanned by default.
const MAX_PAGES_PER_CATALOGUE = Math.max(
  1, Math.min(50, Number(process.env.MAX_PAGES_PER_CATALOGUE || 2))
);
const MAX_DETAILS_PER_SYNC = Math.max(
  1, Math.min(5000, Number(process.env.MAX_DETAILS_PER_SYNC || 2000))
);
const DETAIL_CONCURRENCY = Math.max(
  1, Math.min(10, Number(process.env.DETAIL_CONCURRENCY || 5))
);
const REFRESH_MINUTES = Math.max(
  5, Number(process.env.CATALOG_REFRESH_MINUTES || 30)
);
const STREAM_CACHE_MS = 45 * 60 * 1000;

let syncInFlight = null;
const streamCache = new Map();

const manifest = {
  id: 'com.krishthechief.bestbondagevideos',
  version: '0.3.0',
  name: 'BestBondageVideos',
  description: 'Category and tag catalogue with internal VOE playback for BestBondageVideos.',
  resources: ['catalog', 'meta', 'stream'],
  types: ['movie'],
  idPrefixes: ['bbv:'],
  catalogs: CATALOGUES.map((catalogue) => ({
    type: 'movie',
    id: catalogue.id,
    name: catalogue.label
  })),
  behaviorHints: { adult: true }
};

const makeId = (url) =>
  `bbv:${createHash('sha256').update(url).digest('hex').slice(0, 24)}`;

async function mapLimit(items, limit, worker) {
  let index = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index++];
      await worker(current);
    }
  });
  await Promise.all(runners);
}

app.get('/', (_req, res) => {
  res.json({ name: manifest.name, status: 'ok', manifest: '/manifest.json' });
});
app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.get('/manifest.json', (_req, res) => res.json(manifest));

async function performCatalogSync() {
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    const db = await getDb();
    const videos = db.collection('videos');
    const state = db.collection('sync_state');

    await state.updateOne(
      { _id: 'catalog' },
      { $set: { lastAttemptAt: new Date(), status: 'running' } },
      { upsert: true }
    );

    let listingPages = 0;
    let detailPages = 0;
    let saved = 0;
    let voeFound = 0;
    const candidates = new Map();
    const errors = [];

    try {
      for (const catalogue of CATALOGUES) {
        let pageUrl = `${SOURCE_BASE_URL}${catalogue.path}`;
        const visited = new Set();

        for (
          let page = 0;
          page < MAX_PAGES_PER_CATALOGUE && pageUrl && !visited.has(pageUrl);
          page++
        ) {
          visited.add(pageUrl);
          let html;

          try {
            html = await fetchPage(pageUrl);
            listingPages++;
          } catch (error) {
            errors.push({
              url: pageUrl,
              category: catalogue.label,
              stage: 'listing',
              message: error.message
            });
            console.warn('Skipping unavailable listing page:', pageUrl, error.message);
            break;
          }

          for (const item of parseListing(html, pageUrl, catalogue)) {
            const existing = candidates.get(item.sourceUrl);
            if (!existing) {
              candidates.set(item.sourceUrl, item);
            } else {
              for (const id of item.catalogs) {
                if (!existing.catalogs.includes(id)) existing.catalogs.push(id);
              }
            }
          }

          pageUrl = findNextPageUrl(html, pageUrl);
        }
      }

      const detailQueue = [...candidates.values()].slice(0, MAX_DETAILS_PER_SYNC);
      await mapLimit(detailQueue, DETAIL_CONCURRENCY, async (item) => {
        detailPages++;
        try {
          const detailHtml = await fetchPage(item.sourceUrl);
          const detail = parseDetail(detailHtml, item.sourceUrl);
          if (!detail.title) return;
          if (detail.voeEmbedUrl) voeFound++;

          const canonicalUrl = detail.sourceUrl || item.sourceUrl;
          const record = {
            ...item,
            ...detail,
            id: makeId(canonicalUrl),
            sourceUrl: canonicalUrl,
            active: true,
            updatedAt: new Date()
          };

          await videos.updateOne(
            { id: record.id },
            {
              $set: record,
              $setOnInsert: { createdAt: new Date() }
            },
            { upsert: true }
          );
          saved++;
        } catch (error) {
          errors.push({
            url: item.sourceUrl,
            message: error.message
          });
          console.warn('Skipping detail page:', item.sourceUrl, error.message);
        }
      });

      await state.updateOne(
        { _id: 'catalog' },
        {
          $set: {
            lastSuccessAt: new Date(),
            status: 'success',
            listingPages,
            candidates: candidates.size,
            detailPages,
            saved,
            voeFound,
            errors: errors.slice(0, 25)
          }
        },
        { upsert: true }
      );

      return {
        listingPages,
        candidates: candidates.size,
        detailPages,
        saved,
        voeFound,
        errors: errors.length
      };
    } catch (error) {
      await state.updateOne(
        { _id: 'catalog' },
        {
          $set: {
            status: 'error',
            lastErrorAt: new Date(),
            error: error.message
          }
        },
        { upsert: true }
      );
      throw error;
    }
  })().finally(() => {
    syncInFlight = null;
  });

  return syncInFlight;
}

// Each catalogue request checks the timestamp; a stale catalogue starts one
// background refresh while the current request returns existing catalogue data.
async function refreshIfStale() {
  const db = await getDb();
  const state = await db.collection('sync_state').findOne({ _id: 'catalog' });
  const lastAttempt = state?.lastAttemptAt
    ? new Date(state.lastAttemptAt).getTime()
    : 0;
  const staleAfterMs = REFRESH_MINUTES * 60 * 1000;

  if (!syncInFlight && Date.now() - lastAttempt >= staleAfterMs) {
    void performCatalogSync().catch((error) => {
      console.error('Background catalogue sync failed:', error.message);
    });
  }
}

app.get('/catalog/:type/:id.json', async (req, res, next) => {
  try {
    const catalogue = CATALOGUES.find((item) => item.id === req.params.id);
    if (req.params.type !== 'movie' || !catalogue) {
      return res.json({ metas: [] });
    }

    const skip = Math.max(0, Number(req.query.skip) || 0);
    const db = await getDb();
    await refreshIfStale();

    const videos = await db.collection('videos')
      .find({
        active: { $ne: false },
        catalogs: catalogue.id
      })
      .sort({ updatedAt: -1, title: 1 })
      .skip(skip)
      .limit(100)
      .toArray();

    res.json({
      metas: videos.map((video) => ({
        id: video.id,
        type: 'movie',
        name: video.title,
        poster: video.poster || undefined,
        description: video.description || undefined,
        releaseInfo: video.releaseInfo || undefined,
        genres: video.category && video.category !== 'Uncategorized'
          ? [video.category]
          : undefined
      }))
    });
  } catch (error) {
    next(error);
  }
});

app.get('/meta/:type/:id.json', async (req, res, next) => {
  try {
    const db = await getDb();
    const video = await db.collection('videos').findOne({
      id: req.params.id,
      active: { $ne: false }
    });

    if (!video) return res.status(404).json({ meta: null });

    res.json({
      meta: {
        id: video.id,
        type: 'movie',
        name: video.title,
        poster: video.poster || undefined,
        description: video.description || undefined,
        releaseInfo: video.releaseInfo || undefined,
        genres: video.category && video.category !== 'Uncategorized'
          ? [video.category]
          : undefined,
        website: video.sourceUrl
      }
    });
  } catch (error) {
    next(error);
  }
});

function toStreams(video, resolved) {
  return resolved.sources.map((source) => ({
    name: 'BestBondageVideos',
    title: `${video.title}\n${source.label || source.quality || 'Stream'}`,
    url: source.url,
    quality: source.quality || 'auto',
    type: source.type,
    headers: resolved.headers,
    behaviorHints: {
      proxyHeaders: { request: resolved.headers }
    }
  }));
}

app.get('/stream/:type/:id.json', async (req, res, next) => {
  try {
    if (req.params.type !== 'movie') return res.json({ streams: [] });
    if (process.env.ENABLE_STREAMS === 'false') {
      return res.json({
        streams: [],
        notice: 'Streams are disabled. Unset ENABLE_STREAMS or set it to true.'
      });
    }

    const db = await getDb();
    const video = await db.collection('videos').findOne({
      id: req.params.id,
      active: { $ne: false }
    });
    if (!video) return res.json({ streams: [] });

    let embedUrl = video.voeEmbedUrl;
    if (!embedUrl) {
      try {
        const detailHtml = await fetchPage(video.sourceUrl);
        embedUrl = parseDetail(detailHtml, video.sourceUrl).voeEmbedUrl;
      } catch (error) {
        console.warn('Detail fetch failed during stream resolve:', error.message);
      }
    }
    if (!embedUrl) return res.json({ streams: [] });

    const cached = streamCache.get(embedUrl);
    let resolved;
    if (cached && Date.now() - cached.at < STREAM_CACHE_MS) {
      resolved = cached.value;
    } else {
      resolved = await resolveVoeSources(embedUrl);
      streamCache.set(embedUrl, { at: Date.now(), value: resolved });
    }

    res.json({ streams: toStreams(video, resolved) });
  } catch (error) {
    console.error('Stream resolve failed:', error.message);
    next(error);
  }
});

app.post('/admin/sync', async (req, res, next) => {
  try {
    const expected = process.env.SYNC_API_KEY;
    if (!expected || req.get('x-sync-key') !== expected) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const result = await performCatalogSync();
    res.json({ status: 'success', ...result });
  } catch (error) {
    next(error);
  }
});

app.get('/admin/sync-status', async (req, res, next) => {
  try {
    const expected = process.env.SYNC_API_KEY;
    if (!expected || req.get('x-sync-key') !== expected) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const db = await getDb();
    const state = await db.collection('sync_state').findOne({ _id: 'catalog' });
    res.json(state || { status: 'never-run' });
  } catch (error) {
    next(error);
  }
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Nuvio addon listening on ${PORT}`);
});
