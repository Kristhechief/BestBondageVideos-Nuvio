import 'dotenv/config';
import { MongoClient } from 'mongodb';

let client;
let database;

const SOURCE_HOST = new URL(
  process.env.SOURCE_BASE_URL || 'https://bestbondagevideos.com'
).hostname;

function isVideoSourceUrl(value) {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    if (url.hostname !== SOURCE_HOST) return false;
    // Video pages have one path segment: /<slug>/
    return url.pathname.split('/').filter(Boolean).length === 1;
  } catch {
    return false;
  }
}

/**
 * Removes records from the first addon version and broken records. They use
 * other ids or the site home page as sourceUrl, which blocked the unique
 * indexes and stopped the addon from starting.
 */
async function cleanupVideos(videos) {
  await videos.deleteMany({ id: { $not: /^bbv:/ } });

  const rows = await videos
    .find({}, { projection: { _id: 1, sourceUrl: 1 } })
    .toArray();
  const seen = new Set();
  const drop = [];
  for (const row of rows) {
    if (!isVideoSourceUrl(row.sourceUrl) || seen.has(row.sourceUrl)) {
      drop.push(row._id);
    } else {
      seen.add(row.sourceUrl);
    }
  }
  if (drop.length) {
    await videos.deleteMany({ _id: { $in: drop } });
  }
}

export async function getDb() {
  if (database) return database;

  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not configured');

  client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  await client.connect();
  const db = client.db(process.env.MONGODB_DB || 'bestbondagevideos');

  const videos = db.collection('videos');
  await cleanupVideos(videos);
  await videos.createIndex({ id: 1 }, { unique: true });
  await videos.createIndex({ sourceUrl: 1 }, { unique: true });
  await videos.createIndex({ catalogs: 1, addedAt: -1 });
  await videos.createIndex({ title: 'text' });

  await db.collection('tags').createIndex({ slug: 1 }, { unique: true });
  await db.collection('sync_state').createIndex({ status: 1 });

  database = db;
  return database;
}

export async function closeDb() {
  if (client) await client.close();
  client = undefined;
  database = undefined;
}
