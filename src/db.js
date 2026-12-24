import { MongoClient } from 'mongodb';

let client;
let database;

export async function getDb() {
  if (database) return database;
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not configured');
  client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  await client.connect();
  database = client.db(process.env.MONGODB_DB || 'bestbondagevideos_nuvio');
  await database.collection('videos').createIndex({ id: 1 }, { unique: true });
  await database.collection('videos').createIndex({ title: 'text', description: 'text' });
  await database.collection('videos').createIndex({ category: 1, updatedAt: -1 });
  await database.collection('videos').createIndex({ catalogs: 1, updatedAt: -1 });
  return database;
}

export async function closeDb() {
  if (client) await client.close();
  client = undefined;
  database = undefined;
}
