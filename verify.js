const http = require('http');

const API_URL = 'http://localhost:3000/api';

function request(method, path, body = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(`${API_URL}${path}`);
    const options = {
      method,
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      headers: {
        'Content-Type': 'application/json'
      }
    };

    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        try {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve({ status: res.statusCode, data: data ? JSON.parse(data) : null });
          } else if (res.statusCode === 409 || res.statusCode === 404) {
            resolve({ status: res.statusCode, data: data ? JSON.parse(data) : null });
          } else {
            reject(new Error(`HTTP ${res.statusCode}: ${data}`));
          }
        } catch (e) {
          reject(new Error(`Failed to parse response: ${data}`));
        }
      });
    });

    req.on('error', error => reject(error));

    if (body) {
      req.write(JSON.stringify(body));
    }
    req.end();
  });
}

async function runTests() {
  console.log('Starting API Verification Tests...');
  let createdSlug = '';

  try {
    // 1. Create a Document
    console.log('\\n--- Test 1: Create Document ---');
    const createRes = await request('POST', '/documents', {
      title: 'Verification Test Doc',
      content: 'This is a test document to verify the API functionality.',
      tags: ['test', 'verification'],
      authorName: 'Test Author',
      authorEmail: 'test@example.com'
    });
    
    if (createRes.status === 201 && createRes.data.slug) {
      console.log('✅ Document created successfully');
      createdSlug = createRes.data.slug;
      console.log('   Slug:', createdSlug);
    } else {
      throw new Error(`Failed to create document: ${JSON.stringify(createRes)}`);
    }

    // 2. Retrieve Document
    console.log('\\n--- Test 2: Retrieve Document ---');
    const getRes = await request('GET', `/documents/${createdSlug}`);
    if (getRes.status === 200 && getRes.data.title === 'Verification Test Doc') {
      console.log('✅ Document retrieved successfully');
    } else {
      throw new Error(`Failed to retrieve document: ${JSON.stringify(getRes)}`);
    }

    // 3. Successful Update (OCC)
    console.log('\\n--- Test 3: Successful Update (OCC) ---');
    const updateRes = await request('PUT', `/documents/${createdSlug}`, {
      title: 'Verification Test Doc Updated',
      content: 'Content has been updated.',
      version: 1
    });
    
    if (updateRes.status === 200 && updateRes.data.version === 2) {
      console.log('✅ Document updated successfully (Version incremented to 2)');
    } else {
      throw new Error(`Failed to update document: ${JSON.stringify(updateRes)}`);
    }

    // 4. Update Conflict (OCC)
    console.log('\\n--- Test 4: Update Conflict (OCC) ---');
    const conflictRes = await request('PUT', `/documents/${createdSlug}`, {
      title: 'This should fail',
      content: 'Content should not update.',
      version: 1 // Outdated version
    });
    
    if (conflictRes.status === 409 && conflictRes.data.version === 2) {
      console.log('✅ Conflict handled correctly (Received 409 and latest doc)');
    } else {
      throw new Error(`Failed to handle conflict: ${JSON.stringify(conflictRes)}`);
    }

    // 5. Full-Text Search
    console.log('\\n--- Test 5: Full-Text Search ---');
    const searchRes = await request('GET', '/search?q=updated');
    if (searchRes.status === 200 && Array.isArray(searchRes.data)) {
      console.log(`✅ Search successful (Found ${searchRes.data.length} results)`);
    } else {
      throw new Error(`Failed to search documents: ${JSON.stringify(searchRes)}`);
    }

    // 6. Analytics: Most Edited
    console.log('\\n--- Test 6: Analytics - Most Edited ---');
    const mostEditedRes = await request('GET', '/analytics/most-edited');
    if (mostEditedRes.status === 200 && Array.isArray(mostEditedRes.data)) {
      console.log(`✅ Most edited analytics successful (Received ${mostEditedRes.data.length} records)`);
    } else {
      throw new Error(`Failed to retrieve most edited analytics: ${JSON.stringify(mostEditedRes)}`);
    }

    // 7. Analytics: Tag Co-occurrence
    console.log('\\n--- Test 7: Analytics - Tag Co-occurrence ---');
    const tagCoRes = await request('GET', '/analytics/tag-cooccurrence');
    if (tagCoRes.status === 200 && Array.isArray(tagCoRes.data)) {
      console.log(`✅ Tag co-occurrence analytics successful`);
    } else {
      throw new Error(`Failed to retrieve tag co-occurrence analytics: ${JSON.stringify(tagCoRes)}`);
    }

    console.log('\\n🎉 All API Verification Tests Passed Successfully!');
  } catch (error) {
    console.error('\\n❌ Test Failed:', error.message);
  }
}

// Ensure server is reachable before running
http.get(API_URL + '/analytics/most-edited', (res) => {
  if (res.statusCode) {
    runTests();
  }
}).on('error', (e) => {
  console.error(`❌ Could not connect to API at ${API_URL}. Is the Docker container running?`);
});
