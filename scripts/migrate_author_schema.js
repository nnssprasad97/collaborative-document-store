const { MongoClient } = require('mongodb');
require('dotenv').config();

const uri = process.env.MONGO_URI || 'mongodb://localhost:27017/collab_docs';
const dbName = process.env.DATABASE_NAME || 'collab_docs';

async function migrate() {
  let client;
  try {
    client = new MongoClient(uri);
    await client.connect();
    const db = client.db(dbName);
    const collection = db.collection('documents');

    console.log('Starting background schema migration for author field...');

    let hasMore = true;
    let totalMigrated = 0;
    const BATCH_SIZE = 1000;

    while (hasMore) {
      // Find documents with the old schema (where metadata.author is a string)
      const docs = await collection.find({
        'metadata.author': { $type: 'string' }
      }).limit(BATCH_SIZE).toArray();

      if (docs.length === 0) {
        hasMore = false;
        break;
      }

      console.log(`Processing batch of ${docs.length} documents...`);

      // Prepare bulkWrite operations
      const operations = docs.map(doc => {
        return {
          updateOne: {
            filter: { _id: doc._id },
            update: {
              $set: {
                'metadata.author': {
                  id: null,
                  name: doc.metadata.author,
                  email: null
                }
              }
            }
          }
        };
      });

      // Execute bulkWrite
      if (operations.length > 0) {
        const result = await collection.bulkWrite(operations);
        totalMigrated += result.modifiedCount;
        console.log(`Migrated ${result.modifiedCount} documents in this batch. Total: ${totalMigrated}`);
      }
    }

    console.log(`Migration completed successfully. Total migrated: ${totalMigrated}`);
  } catch (error) {
    console.error('Migration failed:', error);
  } finally {
    if (client) {
      await client.close();
    }
  }
}

migrate();
