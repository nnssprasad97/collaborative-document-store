const http = require('http');
const { connectToDatabase, getDb, closeDatabase } = require('../src/db');
const { generateDummyToken } = require('../src/middleware/auth');
const app = require('../src/server');

const TEST_PORT = 4567;
let server;
let token;
let testSlug;

function request(method, path, body = null, authToken = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(`http://localhost:${TEST_PORT}/api${path}`);
    const options = {
      method,
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      headers: { 'Content-Type': 'application/json' }
    };
    if (authToken) {
      options.headers['Authorization'] = `Bearer ${authToken}`;
    }

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        let parsed = null;
        try { parsed = data ? JSON.parse(data) : null; } catch (e) { /* ignore */ }
        resolve({ status: res.statusCode, data: parsed, raw: data });
      });
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

beforeAll(async () => {
  // Set test env
  process.env.MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/collab_docs_test';
  process.env.DATABASE_NAME = 'collab_docs_test';
  process.env.JWT_SECRET = 'test-secret';

  await connectToDatabase();

  // Clean the test collection
  const db = getDb();
  await db.collection('documents').deleteMany({});

  // Generate a test JWT token
  token = generateDummyToken({ id: 'test-user-1', name: 'Test User', email: 'test@example.com' });

  server = app.listen(TEST_PORT);
}, 30000);

afterAll(async () => {
  if (server) server.close();
  const db = getDb();
  await db.collection('documents').deleteMany({});
  await closeDatabase();
}, 15000);

// =================== DOCUMENT CRUD ===================

describe('Document CRUD', () => {
  test('POST /api/documents - should create a document', async () => {
    const res = await request('POST', '/documents', {
      title: 'Test Document Alpha',
      content: 'This is the content of the test document about MongoDB.',
      tags: ['test', 'mongodb'],
      authorName: 'Test Author',
      authorEmail: 'test@example.com'
    }, token);

    expect(res.status).toBe(201);
    expect(res.data.slug).toBeDefined();
    expect(res.data.version).toBe(1);
    expect(res.data.title).toBe('Test Document Alpha');
    expect(res.data.metadata.author.id).toBe('test-user-1');
    expect(res.data.metadata.author.name).toBe('Test Author');
    expect(res.data.revision_history).toHaveLength(1);
    testSlug = res.data.slug;
  });

  test('POST /api/documents - should reject without auth token', async () => {
    const res = await request('POST', '/documents', {
      title: 'No Auth Doc',
      content: 'Some content',
      tags: [],
      authorName: 'Nobody',
      authorEmail: 'nobody@example.com'
    });

    expect(res.status).toBe(401);
  });

  test('POST /api/documents - should reject invalid input', async () => {
    const res = await request('POST', '/documents', {
      title: '',
      content: '',
      authorName: 'Test',
      authorEmail: 'not-an-email'
    }, token);

    expect(res.status).toBe(400);
    expect(res.data.error).toBe('Validation failed');
  });

  test('GET /api/documents/:slug - should retrieve a document', async () => {
    const res = await request('GET', `/documents/${testSlug}`);

    expect(res.status).toBe(200);
    expect(res.data.slug).toBe(testSlug);
    expect(res.data.title).toBe('Test Document Alpha');
  });

  test('GET /api/documents/:slug - should return 404 for non-existent slug', async () => {
    const res = await request('GET', '/documents/this-slug-does-not-exist');

    expect(res.status).toBe(404);
  });

  test('DELETE /api/documents/:slug - should reject without auth', async () => {
    const res = await request('DELETE', `/documents/${testSlug}`);

    expect(res.status).toBe(401);
  });
});

// =================== OPTIMISTIC CONCURRENCY CONTROL ===================

describe('Optimistic Concurrency Control', () => {
  let occSlug;

  beforeAll(async () => {
    const res = await request('POST', '/documents', {
      title: 'OCC Test Document',
      content: 'Original content for OCC testing.',
      tags: ['occ', 'test'],
      authorName: 'OCC Author',
      authorEmail: 'occ@example.com'
    }, token);
    occSlug = res.data.slug;
  });

  test('PUT /api/documents/:slug - should successfully update with correct version', async () => {
    const res = await request('PUT', `/documents/${occSlug}`, {
      title: 'OCC Test Document Updated',
      content: 'Updated content for OCC testing.',
      version: 1
    }, token);

    expect(res.status).toBe(200);
    expect(res.data.version).toBe(2);
    expect(res.data.title).toBe('OCC Test Document Updated');
    expect(res.data.revision_history.length).toBeGreaterThanOrEqual(2);
  });

  test('PUT /api/documents/:slug - should return 409 on version conflict', async () => {
    const res = await request('PUT', `/documents/${occSlug}`, {
      title: 'This Should Fail',
      content: 'Conflicting content.',
      version: 1 // outdated version
    }, token);

    expect(res.status).toBe(409);
    expect(res.data.version).toBe(2); // latest version in DB
  });

  test('PUT /api/documents/:slug - should reject without auth', async () => {
    const res = await request('PUT', `/documents/${occSlug}`, {
      title: 'No Auth',
      content: 'No auth update',
      version: 2
    });

    expect(res.status).toBe(401);
  });

  test('Revision history should contain real diff content', async () => {
    const res = await request('GET', `/documents/${occSlug}`);

    expect(res.status).toBe(200);
    const latestRevision = res.data.revision_history.find(r => r.version === 2);
    expect(latestRevision).toBeDefined();
    expect(latestRevision.authorId).toBe('test-user-1');
    // Should be a real diff (contains --- or +++ markers)
    expect(latestRevision.contentDiff).toContain('---');
    expect(latestRevision.contentDiff).toContain('+++');
  });
});

// =================== FULL-TEXT SEARCH ===================

describe('Full-Text Search', () => {
  beforeAll(async () => {
    // Insert documents with distinct keywords for search testing
    await request('POST', '/documents', {
      title: 'Elasticsearch vs MongoDB Comparison',
      content: 'A deep dive into comparing Elasticsearch and MongoDB search capabilities.',
      tags: ['search', 'comparison'],
      authorName: 'Search Author',
      authorEmail: 'search@example.com'
    }, token);

    await request('POST', '/documents', {
      title: 'Redis Caching Strategies',
      content: 'Learn about Redis caching strategies for high-performance applications.',
      tags: ['redis', 'caching'],
      authorName: 'Cache Author',
      authorEmail: 'cache@example.com'
    }, token);

    // Wait for text index to catch up
    await new Promise(resolve => setTimeout(resolve, 500));
  });

  test('GET /api/search?q= - should return matching documents with scores', async () => {
    const res = await request('GET', '/search?q=Elasticsearch');

    expect(res.status).toBe(200);
    expect(Array.isArray(res.data)).toBe(true);
    expect(res.data.length).toBeGreaterThanOrEqual(1);
    expect(res.data[0].score).toBeDefined();
    expect(res.data[0].title).toContain('Elasticsearch');
  });

  test('GET /api/search - should return 400 without query parameter', async () => {
    const res = await request('GET', '/search');

    expect(res.status).toBe(400);
  });

  test('GET /api/search?q=...&tags=... - should filter by tags', async () => {
    const res = await request('GET', '/search?q=MongoDB&tags=search');

    expect(res.status).toBe(200);
    expect(Array.isArray(res.data)).toBe(true);
    // All returned docs should have the 'search' tag
    res.data.forEach(doc => {
      expect(doc.tags).toContain('search');
    });
  });

  test('GET /api/search - should support pagination', async () => {
    const res = await request('GET', '/search?q=content&page=1&limit=2');

    expect(res.status).toBe(200);
    expect(Array.isArray(res.data)).toBe(true);
    expect(res.data.length).toBeLessThanOrEqual(2);
  });
});

// =================== ANALYTICS ===================

describe('Analytics', () => {
  test('GET /api/analytics/most-edited - should return top edited documents', async () => {
    const res = await request('GET', '/analytics/most-edited');

    expect(res.status).toBe(200);
    expect(Array.isArray(res.data)).toBe(true);
    expect(res.data.length).toBeLessThanOrEqual(10);
    // Verify descending order by editCount
    for (let i = 1; i < res.data.length; i++) {
      expect(res.data[i - 1].editCount).toBeGreaterThanOrEqual(res.data[i].editCount);
    }
  });

  test('GET /api/analytics/tag-cooccurrence - should return tag pairs with counts', async () => {
    const res = await request('GET', '/analytics/tag-cooccurrence');

    expect(res.status).toBe(200);
    expect(Array.isArray(res.data)).toBe(true);
    if (res.data.length > 0) {
      expect(res.data[0].tags).toBeDefined();
      expect(res.data[0].count).toBeDefined();
      expect(Array.isArray(res.data[0].tags)).toBe(true);
      expect(res.data[0].tags.length).toBe(2);
    }
    // Verify descending order by count
    for (let i = 1; i < res.data.length; i++) {
      expect(res.data[i - 1].count).toBeGreaterThanOrEqual(res.data[i].count);
    }
  });
});

// =================== SCHEMA MIGRATION (Lazy On-Read) ===================

describe('Schema Migration - Lazy On-Read', () => {
  const oldSchemaSlug = 'old-schema-migration-test-' + Date.now();

  beforeAll(async () => {
    // Directly insert a document with the OLD author schema into the DB
    const db = getDb();
    await db.collection('documents').insertOne({
      slug: oldSchemaSlug,
      title: 'Old Schema Document',
      content: 'Document with legacy author string.',
      version: 1,
      tags: ['legacy'],
      metadata: {
        author: 'Legacy Author Name', // OLD schema: string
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
    const res = await request('GET', `/documents/${oldSchemaSlug}`);

    expect(res.status).toBe(200);
    expect(typeof res.data.metadata.author).toBe('object');
    expect(res.data.metadata.author.id).toBeNull();
    expect(res.data.metadata.author.name).toBe('Legacy Author Name');
    expect(res.data.metadata.author.email).toBeNull();
  });
});

// =================== DELETE ===================

describe('Document Deletion', () => {
  let deleteSlug;

  beforeAll(async () => {
    const res = await request('POST', '/documents', {
      title: 'Document To Delete',
      content: 'This document will be deleted.',
      tags: ['delete-test'],
      authorName: 'Delete Author',
      authorEmail: 'delete@example.com'
    }, token);
    deleteSlug = res.data.slug;
  });

  test('DELETE /api/documents/:slug - should delete a document', async () => {
    const res = await request('DELETE', `/documents/${deleteSlug}`, null, token);
    expect(res.status).toBe(204);
  });

  test('GET /api/documents/:slug - should return 404 after deletion', async () => {
    const res = await request('GET', `/documents/${deleteSlug}`);
    expect(res.status).toBe(404);
  });

  test('DELETE /api/documents/:slug - should return 404 for non-existent document', async () => {
    const res = await request('DELETE', '/documents/nonexistent-doc-xyz', null, token);
    expect(res.status).toBe(404);
  });
});
