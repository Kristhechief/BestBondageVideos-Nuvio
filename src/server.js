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
  TAGS
} from './scraper.js';

const app = express();
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '1mb' }));
app.disable('x-powered-by');

const PORT = Number(process.env.PORT || 10000);
const SOURCE_BASE_URL = (
  process.env.SOURCE_BASE_URL || 'https://bestbondagevideos.com'
).replace(/\/$/, '');

const MAX_PAGES_PER_TAG = Math.max(
  1, Math.min(50, Number(process.env.MAX_PAGES_PER_TAG || 20))
);
const MAX_DETAILS_PER_SYNC = Math.max(
  1, Math.min(2000, Number(process.env.MAX_DETAILS_PER_SYNC || 500))
);
const REFRESH_MINUTES = Math.max(
  5, Number(process.env.CATALOG_REFRESH_MINUTES || 30)
);

let syncInFlight = null;

const manifest = {
  id: 'com.krishthechief.bestbondagevideos',
  version: '0.2.0',
  name: 'BestBondageVideos',
  description: 'Tag-based catalogue and metadata integration for BestBondageVideos.',
  resources: ['catalog', 'meta', 'stream'],
  types: ['movie'],
  idPrefixes: ['bbv:'],
  catalogs: TAGS.map((tag) => ({
    type: 'movie',
    id: `bbv-${tag.slug}`,
    name: tag.label
  })),
  behaviorHints: { adult: true }
};

const makeId = (url) =>
  `bbv:${createHash('sha256').update(url).digest('hex').slice(0, 24)}`;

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
      for (const tag of TAGS) {
        let pageUrl = `${SOURCE_BASE_URL}/tag/${tag.slug}/`;
        const visited = new Set();

        for (
          let page = 0;
          page < MAX_PAGES_PER_TAG && pageUrl && !visited.has(pageUrl);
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
              category: tag.label,
              stage: 'listing',
              message: error.message
            });
            console.warn('Skipping unavailable listing page:', pageUrl, error.message);
            break;
          }

          for (const item of parseListing(html, pageUrl, tag.label)) {
            if (!candidates.has(item.sourceUrl)) {
              candidates.set(item.sourceUrl, {
                ...item,
                categories: [item.category]
              });
            } else {
              const existing = candidates.get(item.sourceUrl);
              if (!existing.categories.includes(item.category)) {
                existing.categories.push(item.category);
              }
            }
          }

          pageUrl = findNextPageUrl(html, pageUrl);
        }
      }

      for (const item of candidates.values()) {
        if (detailPages >= MAX_DETAILS_PER_SYNC) break;
        detailPages++;

        try {
          const detailHtml = await fetchPage(item.sourceUrl);
          const detail = parseDetail(detailHtml, item.sourceUrl);
          if (!detail.title) continue;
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
      }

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
    const selectedTag = TAGS.find((tag) => `bbv-${tag.slug}` === req.params.id);
    if (req.params.type !== 'movie' || !selectedTag) {
      return res.json({ metas: [] });
    }

    const db = await getDb();
    await refreshIfStale();

    const videos = await db.collection('videos')
      .find({
        active: { $ne: false },
        $or: [
          { categories: selectedTag.label },
          { category: selectedTag.label }
        ]
      })
      .sort({ updatedAt: -1, title: 1 })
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

app.get('/stream/:type/:id.json', async (req, res, next) => {
  try {
    if (process.env.ENABLE_STREAMS !== 'true') {
      return res.json({
        streams: [],
        notice: 'External player links are disabled. Set ENABLE_STREAMS=true to expose saved embed page URLs.'
      });
    }

    const db = await getDb();
    const video = await db.collection('videos').findOne({
      id: req.params.id,
      active: { $ne: false }
    });

    if (!video?.voeEmbedUrl) return res.json({ streams: [] });

    // VOE embed webpage only, not a direct media-file URL.
    // The client must support externalUrl; no ad/access-control bypass is done.
    res.json({
      streams: [{
        name: 'VOE (external player)',
        title: video.title,
        externalUrl: video.voeEmbedUrl
      }]
    });
  } catch (error) {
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
