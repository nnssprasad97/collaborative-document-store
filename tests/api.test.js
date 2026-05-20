const request = require('supertest');
const { connectToDatabase, getDb, closeDatabase } = require('../src/db');
const { generateDummyToken } = require('../src/middleware/auth');
const app = require('../src/server');

let token;
let testSlug;

beforeAll(async () => {
  process.env.MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/collab_docs_test';
  process.env.DATABASE_NAME = 'collab_docs_test';
  process.env.JWT_SECRET = 'test-secret';

  await connectToDatabase();

  const db = getDb();
  await db.collection('documents').deleteMany({});

  token = generateDummyToken({ id: 'test-user-1', name: 'Test User', email: 'test@example.com' });
}, 30000);

afterAll(async () => {
  const db = getDb();
  await db.collection('documents').deleteMany({});
  await closeDatabase();
}, 15000);

// =================== DOCUMENT CRUD ===================

describe('Document CRUD', () => {
  test('POST /api/documents - should create a document', async () => {
    const res = await request(app)
      .post('/api/documents')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Test Document Alpha',
        content: 'This is the content of the test document about MongoDB.',
        tags: ['test', 'mongodb'],
        authorName: 'Test Author',
        authorEmail: 'test@example.com'
      });

    expect(res.status).toBe(201);
    expect(res.body.slug).toBeDefined();
    expect(res.body.version).toBe(1);
    expect(res.body.title).toBe('Test Document Alpha');
    expect(res.body.metadata.author.id).toBe('test-user-1');
    expect(res.body.metadata.author.name).toBe('Test Author');
    expect(res.body.revision_history).toHaveLength(1);
    testSlug = res.body.slug;
  });

  test('POST /api/documents - should create a document without authorEmail', async () => {
    const res = await request(app)
      .post('/api/documents')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'No Email Document',
        content: 'This document was created without an author email.',
        tags: ['test'],
        authorName: 'No Email Author'
      });

    expect(res.status).toBe(201);
    expect(res.body.metadata.author.email).toBeNull();
  });

  test('POST /api/documents - should reject without auth token', async () => {
    const res = await request(app)
      .post('/api/documents')
      .send({
        title: 'No Auth Doc',
        content: 'Some content',
        tags: [],
        authorName: 'Nobody',
        authorEmail: 'nobody@example.com'
      });

    expect(res.status).toBe(401);
  });

  test('POST /api/documents - should reject invalid input', async () => {
    const res = await request(app)
      .post('/api/documents')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: '',
        content: '',
        authorName: 'Test',
        authorEmail: 'not-an-email'
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Validation failed');
  });

  test('GET /api/documents/:slug - should retrieve a document', async () => {
    const res = await request(app)
      .get(`/api/documents/${testSlug}`);

    expect(res.status).toBe(200);
    expect(res.body.slug).toBe(testSlug);
    expect(res.body.title).toBe('Test Document Alpha');
  });

  test('GET /api/documents/:slug - should return 404 for non-existent slug', async () => {
    const res = await request(app)
      .get('/api/documents/this-slug-does-not-exist');

    expect(res.status).toBe(404);
  });

  test('DELETE /api/documents/:slug - should reject without auth', async () => {
    const res = await request(app)
      .delete(`/api/documents/${testSlug}`);

    expect(res.status).toBe(401);
  });
});

// =================== OPTIMISTIC CONCURRENCY CONTROL ===================

describe('Optimistic Concurrency Control', () => {
  let occSlug;

  beforeAll(async () => {
    const res = await request(app)
      .post('/api/documents')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'OCC Test Document',
        content: 'Original content for OCC testing.',
        tags: ['occ', 'test'],
        authorName: 'OCC Author',
        authorEmail: 'occ@example.com'
      });
    occSlug = res.body.slug;
  });

  test('PUT /api/documents/:slug - should successfully update with correct version', async () => {
    const res = await request(app)
      .put(`/api/documents/${occSlug}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'OCC Test Document Updated',
        content: 'Updated content for OCC testing.',
        version: 1
      });

    expect(res.status).toBe(200);
    expect(res.body.version).toBe(2);
    expect(res.body.title).toBe('OCC Test Document Updated');
    expect(res.body.revision_history.length).toBeGreaterThanOrEqual(2);
  });

  test('PUT /api/documents/:slug - should return 409 on version conflict', async () => {
    const res = await request(app)
      .put(`/api/documents/${occSlug}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'This Should Fail',
        content: 'Conflicting content.',
        version: 1
      });

    expect(res.status).toBe(409);
    expect(res.body.version).toBe(2);
  });

  test('PUT /api/documents/:slug - should reject without auth', async () => {
    const res = await request(app)
      .put(`/api/documents/${occSlug}`)
      .send({
        title: 'No Auth',
        content: 'No auth update',
        version: 2
      });

    expect(res.status).toBe(401);
  });

  test('Revision history should contain real diff content', async () => {
    const res = await request(app)
      .get(`/api/documents/${occSlug}`);

    expect(res.status).toBe(200);
    const latestRevision = res.body.revision_history.find(r => r.version === 2);
    expect(latestRevision).toBeDefined();
    expect(latestRevision.authorId).toBe('test-user-1');
    expect(latestRevision.contentDiff).toContain('---');
    expect(latestRevision.contentDiff).toContain('+++');
  });
});

// =================== FULL-TEXT SEARCH ===================

describe('Full-Text Search', () => {
  beforeAll(async () => {
    await request(app)
      .post('/api/documents')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Elasticsearch vs MongoDB Comparison',
        content: 'A deep dive into comparing Elasticsearch and MongoDB search capabilities.',
        tags: ['search', 'comparison'],
        authorName: 'Search Author'
      });

    await request(app)
      .post('/api/documents')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Redis Caching Strategies',
        content: 'Learn about Redis caching strategies for high-performance applications.',
        tags: ['redis', 'caching'],
        authorName: 'Cache Author'
      });

    await new Promise(resolve => setTimeout(resolve, 500));
  });

  test('GET /api/search?q= - should return results with scores and pagination metadata', async () => {
    const res = await request(app)
      .get('/api/search?q=Elasticsearch');

    expect(res.status).toBe(200);
    expect(res.body.results).toBeDefined();
    expect(Array.isArray(res.body.results)).toBe(true);
    expect(res.body.results.length).toBeGreaterThanOrEqual(1);
    expect(res.body.results[0].score).toBeDefined();
    expect(res.body.page).toBeDefined();
    expect(res.body.limit).toBeDefined();
    expect(res.body.total).toBeDefined();
  });

  test('GET /api/search - should return 400 without query parameter', async () => {
    const res = await request(app)
      .get('/api/search');

    expect(res.status).toBe(400);
  });

  test('GET /api/search?q=...&tags=... - should filter by tags', async () => {
    const res = await request(app)
      .get('/api/search?q=MongoDB&tags=search');

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.results)).toBe(true);
    res.body.results.forEach(doc => {
      expect(doc.tags).toContain('search');
    });
  });

  test('GET /api/search - should support pagination', async () => {
    const res = await request(app)
      .get('/api/search?q=content&page=1&limit=2');

    expect(res.status).toBe(200);
    expect(res.body.results.length).toBeLessThanOrEqual(2);
    expect(res.body.page).toBe(1);
    expect(res.body.limit).toBe(2);
  });
});

// =================== ANALYTICS ===================

describe('Analytics', () => {
  test('GET /api/analytics/most-edited - should return top edited documents', async () => {
    const res = await request(app)
      .get('/api/analytics/most-edited');

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeLessThanOrEqual(10);
    for (let i = 1; i < res.body.length; i++) {
      expect(res.body[i - 1].editCount).toBeGreaterThanOrEqual(res.body[i].editCount);
    }
  });

  test('GET /api/analytics/most-edited?limit=3 - should respect limit param', async () => {
    const res = await request(app)
      .get('/api/analytics/most-edited?limit=3');

    expect(res.status).toBe(200);
    expect(res.body.length).toBeLessThanOrEqual(3);
  });

  test('GET /api/analytics/tag-cooccurrence - should return tag pairs with counts', async () => {
    const res = await request(app)
      .get('/api/analytics/tag-cooccurrence');

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    if (res.body.length > 0) {
      expect(res.body[0].tags).toBeDefined();
      expect(res.body[0].count).toBeDefined();
      expect(Array.isArray(res.body[0].tags)).toBe(true);
      expect(res.body[0].tags.length).toBe(2);
    }
    for (let i = 1; i < res.body.length; i++) {
      expect(res.body[i - 1].count).toBeGreaterThanOrEqual(res.body[i].count);
    }
  });
});

// =================== SCHEMA MIGRATION (Lazy On-Read) ===================

describe('Schema Migration - Lazy On-Read', () => {
  const oldSchemaSlug = 'old-schema-migration-test-' + Date.now();

  beforeAll(async () => {
    const db = getDb();
    await db.collection('documents').insertOne({
      slug: oldSchemaSlug,
      title: 'Old Schema Document',
      content: 'Document with legacy author string.',
      version: 1,
      tags: ['legacy'],
      metadata: {
        author: 'Legacy Author Name',
        createdAt: new Date(),
        updatedAt: new Date(),
        wordCount: 5
      },
      revision_history: [
        { version: 1, updatedAt: new Date(), authorId: null, contentDiff: 'Initial creation' }
      ]
    });
  });

  test('GET /api/documents/:slug - should transform old author string to object', async () => {
    const res = await request(app)
      .get(`/api/documents/${oldSchemaSlug}`);

    expect(res.status).toBe(200);
    expect(typeof res.body.metadata.author).toBe('object');
    expect(res.body.metadata.author.id).toBeNull();
    expect(res.body.metadata.author.name).toBe('Legacy Author Name');
    expect(res.body.metadata.author.email).toBeNull();
  });
});

// =================== DELETE ===================

describe('Document Deletion', () => {
  let deleteSlug;

  beforeAll(async () => {
    const res = await request(app)
      .post('/api/documents')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Document To Delete',
        content: 'This document will be deleted.',
        tags: ['delete-test'],
        authorName: 'Delete Author'
      });
    deleteSlug = res.body.slug;
  });

  test('DELETE /api/documents/:slug - should delete a document', async () => {
    const res = await request(app)
      .delete(`/api/documents/${deleteSlug}`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(204);
  });

  test('GET /api/documents/:slug - should return 404 after deletion', async () => {
    const res = await request(app)
      .get(`/api/documents/${deleteSlug}`);

    expect(res.status).toBe(404);
  });

  test('DELETE /api/documents/:slug - should return 404 for non-existent document', async () => {
    const res = await request(app)
      .delete('/api/documents/nonexistent-doc-xyz')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(404);
  });
});
