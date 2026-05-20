const { getDb } = require('./db');
const slugify = require('slugify');

async function seedDatabase() {
  const db = getDb();
  const collection = db.collection('documents');

  const count = await collection.countDocuments();
  if (count > 0) {
    console.log(`Collection 'documents' already contains ${count} documents. Skipping seed.`);
    return;
  }

  console.log('Seeding database with 10,000 documents...');
  const docs = [];
  const tagPool = ['mongodb', 'guide', 'api-design', 'nodejs', 'docker', 'devops', 'security', 'performance', 'testing', 'architecture'];

  for (let i = 1; i <= 10000; i++) {
    const title = `Wiki Document ${i}: ${tagPool[i % tagPool.length]} Guide`;
    const slug = slugify(title, { lower: true, strict: true }) + '-' + Math.random().toString(36).substring(2, 8);

    // Vary content for richer text search
    const content = `This is an in-depth guide about ${tagPool[i % tagPool.length]}. ` +
      `Document number ${i} covers topics related to MongoDB, Express.js, and Node.js. ` +
      `It explains advanced patterns such as optimistic concurrency control and aggregation pipelines. ` +
      `Keywords: ${tagPool[(i + 1) % tagPool.length]}, ${tagPool[(i + 2) % tagPool.length]}.`;

    // ~10% old schema (string-based author)
    const isOldSchema = i % 10 === 0;

    // Assign 2-3 random tags from the pool
    const docTags = [
      tagPool[i % tagPool.length],
      tagPool[(i + 3) % tagPool.length]
    ];
    if (i % 3 === 0) docTags.push(tagPool[(i + 5) % tagPool.length]);

    let authorData;
    if (isOldSchema) {
      authorData = `Author ${i}`;
    } else {
      authorData = {
        id: `user-${i}`,
        name: `Author ${i}`,
        email: `author${i}@example.com`
      };
    }

    // Some documents get extra revision history entries for analytics testing
    const revisionCount = i % 50 === 0 ? Math.floor(Math.random() * 15) + 5 : 1;
    const revisionHistory = [];
    for (let r = 1; r <= revisionCount; r++) {
      revisionHistory.push({
        version: r,
        updatedAt: new Date(Date.now() - (revisionCount - r) * 3600000),
        authorId: isOldSchema ? null : `user-${i}`,
        contentDiff: r === 1 ? 'Initial creation' : `Edit #${r}: Updated content section`
      });
    }

    const doc = {
      slug,
      title,
      content,
      version: revisionCount,
      tags: docTags,
      metadata: {
        author: authorData,
        createdAt: new Date(),
        updatedAt: new Date(),
        wordCount: content.split(/\s+/).filter(w => w.length > 0).length
      },
      revision_history: revisionHistory
    };

    docs.push(doc);

    if (docs.length === 1000) {
      await collection.insertMany(docs);
      docs.length = 0;
      console.log(`Inserted ${i} documents...`);
    }
  }

  console.log('Database seeded successfully with 10,000 documents.');
}

module.exports = { seedDatabase };
