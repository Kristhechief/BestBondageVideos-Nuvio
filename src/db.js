import 'dotenv/config';
import { MongoClient } from 'mongodb';

let client;
let database;

export async function getDb() {
  if (database) return database;

  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not configured');

  client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  await client.connect();
  database = client.db(process.env.MONGODB_DB || 'bestbondagevideos');

  const videos = database.collection('videos');
  await videos.createIndex({ id: 1 }, { unique: true });
  await videos.createIndex({ sourceUrl: 1 }, { unique: true });
  await videos.createIndex({ catalogs: 1, addedAt: -1 });
  await videos.createIndex({ title: 'text' });

  await database
    .collection('tags')
    .createIndex({ slug: 1 }, { unique: true });
  await database
    .collection('sync_state')
    .createIndex({ status: 1 });

  return database;
}

export async function closeDb() {
  if (client) await client.close();
  client = undefined;
  database = undefined;
}
