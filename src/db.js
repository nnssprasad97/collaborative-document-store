require('dotenv').config();
const { MongoClient } = require('mongodb');

const uri = process.env.MONGO_URI || 'mongodb://localhost:27017/collab_docs';
const dbName = process.env.DATABASE_NAME || 'collab_docs';

let client;
let db;

async function connectToDatabase() {
  if (db) return db;
  client = new MongoClient(uri);
  await client.connect();
  db = client.db(dbName);
  console.log(`Connected to MongoDB at ${uri}`);

  // Ensure indexes exist regardless of whether seeding runs
  await ensureIndexes();

  return db;
}

async function ensureIndexes() {
  const collection = db.collection('documents');
  await collection.createIndex({ slug: 1 }, { unique: true });
  await collection.createIndex({ title: 'text', content: 'text' });
  console.log('Database indexes verified.');
}

function getDb() {
  if (!db) {
    throw new Error('Database not initialized. Call connectToDatabase first.');
  }
  return db;
}

async function closeDatabase() {
  if (client) {
    await client.close();
    client = null;
    db = null;
  }
}

module.exports = {
  connectToDatabase,
  getDb,
  closeDatabase
};
