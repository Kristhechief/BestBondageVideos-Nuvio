import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import { createHash } from 'node:crypto';
import { getDb } from './db.js';
import { fetchPage, parseListing, parseDetail } from './scraper.js';

const app = express();
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '1mb' }));
app.disable('x-powered-by');

const PORT = Number(process.env.PORT || 10000);
const BASE_URL = (process.env.BASE_URL || '').replace(/\/$/, '');
const SOURCE_BASE_URL = (process.env.SOURCE_BASE_URL || 'https://bestbondagevideos.com').replace(/\/$/, '');
const manifest = {
  id: 'com.krishthechief.bestbondagevideos', version: '0.1.0', name: 'BestBondageVideos',
  description: 'Catalog and metadata integration for authorized content from BestBondageVideos.',
  resources: ['catalog', 'meta', 'stream'], types: ['movie'], idPrefixes: ['bbv:'],
  catalogs: [{ type: 'movie', id: 'bbv-videos', name: 'BestBondageVideos' }],
  behaviorHints: { adult: true }
};
const makeId = (url) => `bbv:${createHash('sha256').update(url).digest('hex').slice(0, 24)}`;

app.get('/', (_req, res) => res.json({ name: manifest.name, status: 'ok', manifest: '/manifest.json' }));
app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.get('/manifest.json', (_req, res) => res.json(manifest));

app.get('/catalog/:type/:id.json', async (req, res, next) => {
  try {
    if (req.params.type !== 'movie' || req.params.id !== 'bbv-videos') return res.json({ metas: [] });
    const db = await getDb();
    const videos = await db.collection('videos').find({ active: { $ne: false } })
      .sort({ publishedAt: -1, title: 1 }).limit(100).toArray();
    res.json({ metas: videos.map(v => ({
      id: v.id, type: 'movie', name: v.title, poster: v.poster || undefined,
      description: v.description || undefined, releaseInfo: v.releaseInfo || undefined,
      genres: v.category && v.category !== 'Uncategorized' ? [v.category] : undefined
    })) });
  } catch (error) { next(error); }
});

app.get('/meta/:type/:id.json', async (req, res, next) => {
  try {
    const db = await getDb();
    const video = await db.collection('videos').findOne({ id: req.params.id, active: { $ne: false } });
    if (!video) return res.status(404).json({ meta: null });
    res.json({ meta: {
      id: video.id, type: 'movie', name: video.title, poster: video.poster || undefined,
      description: video.description || undefined, releaseInfo: video.releaseInfo || undefined,
      genres: video.category && video.category !== 'Uncategorized' ? [video.category] : undefined,
      website: video.sourceUrl
    } });
  } catch (error) { next(error); }
});

app.get('/stream/:type/:id.json', async (req, res, next) => {
  try {
    if (process.env.ENABLE_STREAMS !== 'true') {
      return res.json({ streams: [], notice: 'Stream integration is disabled until authorized delivery details are configured.' });
    }
    const db = await getDb();
    const video = await db.collection('videos').findOne({ id: req.params.id, active: { $ne: false } });
    if (!video) return res.json({ streams: [] });
    // The approved delivery adapter should populate authorizedStreams; no page scraping
    // or DRM/authentication circumvention is performed by this endpoint.
    const streams = Array.isArray(video.authorizedStreams) ? video.authorizedStreams : [];
    res.json({ streams: streams.map(s => ({ name: s.name || 'Source', title: s.title || video.title, url: s.url, type: s.type || 'url' })).filter(s => /^https?:\/\//.test(s.url || '')) });
  } catch (error) { next(error); }
});

app.post('/admin/sync', async (req, res, next) => {
  try {
    const expected = process.env.SYNC_API_KEY;
    if (!expected || req.get('x-sync-key') !== expected) return res.status(401).json({ error: 'Unauthorized' });
    const startUrl = req.body?.url || `${SOURCE_BASE_URL}/`;
    const html = await fetchPage(startUrl);
    const candidates = parseListing(html, startUrl);
    const db = await getDb();
    const videos = db.collection('videos');
    let saved = 0;
    for (const item of candidates) {
      try {
        const detailHtml = await fetchPage(item.sourceUrl);
        const detail = parseDetail(detailHtml, item.sourceUrl);
        if (!detail.title) continue;
        const record = { ...item, ...detail, id: makeId(item.sourceUrl), active: true, updatedAt: new Date() };
        await videos.updateOne({ id: record.id }, { $set: record, $setOnInsert: { createdAt: new Date() } }, { upsert: true });
        saved++;
      } catch (error) {
        console.warn('Skipping source page:', item.sourceUrl, error.message);
      }
    }
    res.json({ scanned: candidates.length, saved, note: 'Generic HTML extraction only; inspect selectors and pagination before enabling scheduled imports.' });
  } catch (error) { next(error); }
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, '0.0.0.0', () => console.log(`Nuvio addon listening on ${PORT}`));
