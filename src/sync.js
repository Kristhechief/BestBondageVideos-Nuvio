import 'dotenv/config';
import { createHash } from 'node:crypto';
import { getDb } from './db.js';
import {
  sourceBaseUrl,
  discoverTags,
  fetchPage,
  parseListing,
  findNextPageUrl,
  parseDetail
} from './scraper.js';

const num = (value, fallback, min, max) =>
  Math.max(min, Math.min(max, Number(value || fallback)));

const MAX_PAGES = num(process.env.MAX_PAGES_PER_CATALOGUE, 2, 1, 10);
const CONCURRENCY = num(process.env.DETAIL_CONCURRENCY, 5, 1, 10);
const SYNC_INTERVAL_MS =
  num(process.env.SYNC_INTERVAL_MINUTES, 15, 1, 1440) * 60 * 1000;
const TAGS_REFRESH_MS =
  num(process.env.TAGS_REFRESH_MINUTES, 60, 5, 1440) * 60 * 1000;

let inFlight = null;
let tagsCache = [];
let tagsLoadedAt = 0;

export function makeId(url) {
  return `bbv:${createHash('sha256').update(url).digest('hex').slice(0, 24)}`;
}

export function cachedTags() {
  return tagsCache;
}

/** Tag list for the manifest. Refreshes from the site, falls back to MongoDB. */
export async function getTags({ force = false } = {}) {
  if (!force && tagsCache.length && Date.now() - tagsLoadedAt < TAGS_REFRESH_MS) {
    return tagsCache;
  }

  let db = null;
  try {
    db = await getDb();
  } catch (error) {
    console.warn('Database unavailable for tag refresh:', error.message);
  }

  try {
    const tags = await discoverTags();
    if (tags.length) {
      tagsCache = tags;
      tagsLoadedAt = Date.now();
      if (db) {
        const now = new Date();
        try {
          await db.collection('tags').bulkWrite(
            tags.map((tag) => ({
              updateOne: {
                filter: { slug: tag.slug },
                update: {
                  $set: { ...tag, lastSeenAt: now },
                  $setOnInsert: { firstSeenAt: now }
                },
                upsert: true
              }
            })),
            { ordered: false }
          );
        } catch (error) {
          console.warn('Tag save failed:', error.message);
        }
      }
      return tags;
    }
  } catch (error) {
    console.warn('Tag refresh failed:', error.message);
  }

  if (!tagsCache.length && db) {
    try {
      const saved = await db.collection('tags').find({}).toArray();
      tagsCache = saved.map(({ slug, label, id, path }) => ({
        slug,
        label,
        id,
        path
      }));
      tagsLoadedAt = Date.now();
    } catch (error) {
      console.warn('Saved tags read failed:', error.message);
    }
  }
  return tagsCache;
}

async function mapLimit(items, limit, worker) {
  let index = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (index < items.length) {
      const current = items[index++];
      await worker(current, index - 1);
    }
  });
  await Promise.all(runners);
}

/**
 * Scans pages 1 and 2 of every tag. New videos are saved with their detail
 * page and VOE link. Existing videos only get new tag links added.
 */
export function performSync() {
  if (inFlight) return inFlight;

  inFlight = runSync().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function runSync() {
  const startedAt = new Date();
  const db = await getDb();
  const videos = db.collection('videos');
  const state = db.collection('sync_state');

  await state.updateOne(
    { _id: 'catalog' },
    { $set: { status: 'running', lastAttemptAt: startedAt } },
    { upsert: true }
  );

  const stats = {
    tags: 0,
    listingPages: 0,
    found: 0,
    detailPages: 0,
    newVideos: 0,
    updated: 0,
    voeFound: 0,
    errors: 0
  };
  const errors = [];

  try {
    const tags = await getTags({ force: true });
    stats.tags = tags.length;

    // Collect every listed video and which tag catalogues it belongs to.
    const listed = new Map();
    for (const tag of tags) {
      let pageUrl = `${sourceBaseUrl}${tag.path}`;
      const visited = new Set();

      for (
        let page = 0;
        page < MAX_PAGES && pageUrl && !visited.has(pageUrl);
        page++
      ) {
        visited.add(pageUrl);
        let html;
        try {
          html = await fetchPage(pageUrl);
          stats.listingPages++;
        } catch (error) {
          errors.push({ stage: 'listing', url: pageUrl, message: error.message });
          stats.errors++;
          break;
        }

        for (const item of parseListing(html, pageUrl, tag)) {
          const existing = listed.get(item.sourceUrl);
          if (!existing) {
            listed.set(item.sourceUrl, {
              ...item,
              catalogs: new Set(item.catalogs)
            });
          } else {
            item.catalogs.forEach((id) => existing.catalogs.add(id));
          }
        }

        pageUrl = findNextPageUrl(html, pageUrl);
      }
    }
    stats.found = listed.size;

    // Existing records for the listed videos.
    const urls = [...listed.keys()];
    const ids = urls.map(makeId);
    const existing = new Map();
    for (let i = 0; i < ids.length; i += 500) {
      const rows = await videos
        .find(
          { id: { $in: ids.slice(i, i + 500) } },
          { projection: { id: 1, sourceUrl: 1, voeEmbedUrl: 1, catalogs: 1 } }
        )
        .toArray();
      rows.forEach((row) => existing.set(row.sourceUrl, row));
    }

    const toDetail = [];
    const catalogOps = [];
    for (const [url, item] of listed) {
      const old = existing.get(url);
      const cats = [...item.catalogs];

      if (!old) {
        toDetail.push({ url, item });
        continue;
      }

      const have = new Set(old.catalogs || []);
      const missing = cats.filter((id) => !have.has(id));
      if (missing.length) {
        catalogOps.push({
          updateOne: {
            filter: { id: old.id },
            update: { $addToSet: { catalogs: { $each: missing } } }
          }
        });
        stats.updated++;
      }
      if (!old.voeEmbedUrl) toDetail.push({ url, item });
    }
    if (catalogOps.length) {
      await videos.bulkWrite(catalogOps, { ordered: false });
    }

    // Read detail pages for new videos (or old ones with no VOE link yet).
    // Earlier items in the listing are newer uploads, so they get a later
    // addedAt time. Catalogues sort by addedAt to show new uploads first.
    const now = Date.now();
    await mapLimit(toDetail, CONCURRENCY, async ({ url, item }, index) => {
      stats.detailPages++;
      try {
        const html = await fetchPage(url);
        const detail = parseDetail(html, url);
        if (!detail.title) return;
        if (detail.voeEmbedUrl) stats.voeFound++;

        const canonical = detail.sourceUrl || url;
        const id = makeId(canonical);
        const addedAt = new Date(now - index * 1000);

        const result = await videos.updateOne(
          { id },
          {
            $set: {
              id,
              sourceUrl: canonical,
              title: detail.title || item.title,
              poster: detail.poster || item.poster,
              description: detail.description,
              voeEmbedUrl: detail.voeEmbedUrl,
              active: true,
              updatedAt: new Date()
            },
            $addToSet: { catalogs: { $each: [...item.catalogs] } },
            $setOnInsert: { addedAt, createdAt: new Date() }
          },
          { upsert: true }
        );

        if (result.upsertedCount) stats.newVideos++;
        else stats.updated++;
      } catch (error) {
        errors.push({ stage: 'detail', url, message: error.message });
        stats.errors++;
      }
    });

    await state.updateOne(
      { _id: 'catalog' },
      {
        $set: {
          status: 'success',
          lastSuccessAt: new Date(),
          finishedAt: new Date(),
          durationMs: Date.now() - startedAt.getTime(),
          ...stats,
          errors: errors.slice(0, 25)
        }
      },
      { upsert: true }
    );

    return stats;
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
}

/** Starts a background sync when the last attempt is older than the interval. */
export async function syncIfStale() {
  if (inFlight) return;
  const db = await getDb();
  const state = await db.collection('sync_state').findOne({ _id: 'catalog' });
  const last = state?.lastAttemptAt
    ? new Date(state.lastAttemptAt).getTime()
    : 0;

  if (Date.now() - last >= SYNC_INTERVAL_MS) {
    void performSync().catch((error) => {
      console.error('Background sync failed:', error.message);
    });
  }
}

let timer = null;

/** Runs syncIfStale once a minute while the server is awake. */
export function startScheduler() {
  if (timer) return;
  const tick = () => {
    void getDb()
      .then(() => syncIfStale())
      .catch((error) => console.warn('Scheduler tick failed:', error.message));
  };
  timer = setInterval(tick, 60 * 1000);
  setTimeout(tick, 2000);
}
