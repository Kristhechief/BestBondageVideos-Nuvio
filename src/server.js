import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import { getDb } from './db.js';
import { fetchPage, parseDetail, resolveVoeSources } from './scraper.js';
import {
  getTags,
  cachedTags,
  performSync,
  syncIfStale,
  startScheduler
} from './sync.js';

const app = express();
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '1mb' }));
app.disable('x-powered-by');

const PORT = Number(process.env.PORT || 10000);
const STREAM_CACHE_MS = 45 * 60 * 1000;
const streamCache = new Map();

function buildManifest() {
  return {
    id: 'com.kristhechief.bestbondagevideos',
    version: '1.0.0',
    name: 'BestBondageVideos Tags',
    description:
      'Every tag catalogue from BestBondageVideos with in-player VOE streams.',
    resources: ['catalog', 'meta', 'stream'],
    types: ['movie'],
    idPrefixes: ['bbv:'],
    catalogs: cachedTags().map((tag) => ({
      type: 'movie',
      id: tag.id,
      name: tag.label
    })),
    behaviorHints: { adult: true }
  };
}

const requireKey = (req, res, next) => {
  const expected = process.env.SYNC_API_KEY;
  if (!expected || req.get('x-sync-key') !== expected) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
};

app.get('/', (_req, res) => {
  res.json({
    name: 'BestBondageVideos Tags addon',
    status: 'ok',
    manifest: '/manifest.json'
  });
});

app.get('/health', async (_req, res) => {
  try {
    await getDb();
    res.json({ status: 'ok', db: 'connected' });
  } catch (error) {
    res.json({ status: 'ok', db: 'error', error: error.message });
  }
});

app.get('/manifest.json', async (_req, res, next) => {
  try {
    await getTags();
    res.json(buildManifest());
  } catch (error) {
    next(error);
  }
});

app.get('/catalog/:type/:id.json', async (req, res, next) => {
  try {
    if (req.params.type !== 'movie') return res.json({ metas: [] });

    const tags = await getTags();
    const tag = tags.find((item) => item.id === req.params.id);
    if (!tag) return res.json({ metas: [] });

    const skip = Math.max(0, Number(req.query.skip) || 0);
    const db = await getDb();

    void syncIfStale().catch((error) =>
      console.warn('Stale check failed:', error.message)
    );

    const videos = await db
      .collection('videos')
      .find({ active: { $ne: false }, catalogs: tag.id })
      .sort({ addedAt: -1, id: 1 })
      .skip(skip)
      .limit(100)
      .toArray();

    const labelById = new Map(tags.map((item) => [item.id, item.label]));

    res.json({
      metas: videos.map((video) => ({
        id: video.id,
        type: 'movie',
        name: video.title,
        poster: video.poster || undefined,
        description: video.description || undefined,
        genres: (video.catalogs || [])
          .map((id) => labelById.get(id))
          .filter(Boolean)
      }))
    });
  } catch (error) {
    next(error);
  }
});

app.get('/meta/:type/:id.json', async (req, res, next) => {
  try {
    if (req.params.type !== 'movie') return res.status(404).json({ meta: null });

    const db = await getDb();
    const video = await db.collection('videos').findOne({
      id: req.params.id,
      active: { $ne: false }
    });
    if (!video) return res.status(404).json({ meta: null });

    const labelById = new Map(cachedTags().map((item) => [item.id, item.label]));

    res.json({
      meta: {
        id: video.id,
        type: 'movie',
        name: video.title,
        poster: video.poster || undefined,
        description: video.description || undefined,
        genres: (video.catalogs || [])
          .map((id) => labelById.get(id))
          .filter(Boolean),
        website: video.sourceUrl
      }
    });
  } catch (error) {
    next(error);
  }
});

app.get('/stream/:type/:id.json', async (req, res, next) => {
  try {
    if (req.params.type !== 'movie') return res.json({ streams: [] });
    if (process.env.ENABLE_STREAMS === 'false') {
      return res.json({ streams: [] });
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
        const html = await fetchPage(video.sourceUrl);
        embedUrl = parseDetail(html, video.sourceUrl).voeEmbedUrl;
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

    res.json({
      streams: resolved.sources.map((source) => ({
        name: 'BestBondageVideos',
        title: `${video.title}\n${source.label || source.quality || 'Stream'}`,
        url: source.url,
        quality: source.quality || 'auto',
        type: source.type,
        headers: resolved.headers,
        behaviorHints: {
          proxyHeaders: { request: resolved.headers }
        }
      }))
    });
  } catch (error) {
    console.error('Stream resolve failed:', error.message);
    res.status(500).json({ streams: [], error: error.message });
  }
});

app.post('/admin/sync', requireKey, async (_req, res, next) => {
  try {
    const result = await performSync();
    res.json({ status: 'success', ...result });
  } catch (error) {
    next(error);
  }
});

app.get('/admin/sync-status', requireKey, async (_req, res, next) => {
  try {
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

async function bootstrap() {
  try {
    await getDb();
    await getTags();
    startScheduler();
  } catch (error) {
    console.error('Bootstrap failed:', error.message);
  }
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Nuvio addon listening on ${PORT}`);
  void bootstrap();
});
