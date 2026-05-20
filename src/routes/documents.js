const express = require('express');
const { z } = require('zod');
const { createPatch } = require('diff');
const { getDb } = require('../db');
const { authenticateToken } = require('../middleware/auth');
const slugify = require('slugify');

const router = express.Router();

// --- Zod Validation Schemas ---
const createDocumentSchema = z.object({
  title: z.string().min(1, 'Title is required').max(500),
  content: z.string().min(1, 'Content is required'),
  tags: z.array(z.string().max(50)).optional().default([]),
  authorName: z.string().min(1, 'Author name is required').max(100),
  authorEmail: z.string().email('Invalid email format').optional().nullable().default(null)
});

const updateDocumentSchema = z.object({
  title: z.string().min(1, 'Title is required').max(500),
  content: z.string().min(1, 'Content is required'),
  version: z.number().int().positive('Version must be a positive integer')
});

// POST /api/documents
router.post('/', authenticateToken, async (req, res, next) => {
  try {
    const parsed = createDocumentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation failed', details: parsed.error.issues });
    }

    const { title, content, tags, authorName, authorEmail } = parsed.data;
    const db = getDb();
    const collection = db.collection('documents');

    // Generate unique slug
    let baseSlug = slugify(title, { lower: true, strict: true });
    let finalSlug = baseSlug;
    let counter = 1;

    while (await collection.findOne({ slug: finalSlug })) {
      finalSlug = `${baseSlug}-${counter}`;
      counter++;
    }

    const now = new Date();
    const newDoc = {
      slug: finalSlug,
      title,
      content,
      version: 1,
      tags,
      metadata: {
        author: {
          id: req.user.id,
          name: authorName,
          email: authorEmail
        },
        createdAt: now,
        updatedAt: now,
        wordCount: content.split(/\s+/).filter(w => w.length > 0).length
      },
      revision_history: [
        {
          version: 1,
          updatedAt: now,
          authorId: req.user.id,
          contentDiff: 'Initial creation'
        }
      ]
    };

    await collection.insertOne(newDoc);
    res.status(201).json(newDoc);
  } catch (error) {
    next(error);
  }
});

// GET /api/documents/:slug
router.get('/:slug', async (req, res, next) => {
  try {
    const db = getDb();
    const collection = db.collection('documents');

    const doc = await collection.findOne({ slug: req.params.slug });

    if (!doc) {
      return res.status(404).json({ error: 'Document not found' });
    }

    // Lazy On-Read Migration: convert old string author to new object format
    if (doc.metadata && typeof doc.metadata.author === 'string') {
      doc.metadata.author = {
        id: null,
        name: doc.metadata.author,
        email: null
      };
    }

    res.status(200).json(doc);
  } catch (error) {
    next(error);
  }
});

// PUT /api/documents/:slug
router.put('/:slug', authenticateToken, async (req, res, next) => {
  try {
    const parsed = updateDocumentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation failed', details: parsed.error.issues });
    }

    const { title, content, version } = parsed.data;
    const db = getDb();
    const collection = db.collection('documents');

    // Fetch the old document to compute a real diff
    const oldDoc = await collection.findOne({ slug: req.params.slug });
    if (!oldDoc) {
      return res.status(404).json({ error: 'Document not found' });
    }

    // Generate a real content diff only if content changed
    let contentDiff = 'No content changes';
    if (oldDoc.content !== content) {
      contentDiff = createPatch(
        req.params.slug,
        oldDoc.content || '',
        content || '',
        'old',
        'new'
      );
    }

    const newVersion = version + 1;

    // Atomic OCC update
    const updateResult = await collection.findOneAndUpdate(
      { slug: req.params.slug, version: version },
      {
        $set: {
          title: title,
          content: content,
          'metadata.updatedAt': new Date(),
          'metadata.wordCount': content.split(/\s+/).filter(w => w.length > 0).length
        },
        $inc: { version: 1 },
        $push: {
          revision_history: {
            $each: [{
              version: newVersion,
              updatedAt: new Date(),
              authorId: req.user.id,
              contentDiff: contentDiff
            }],
            $slice: -20
          }
        }
      },
      { returnDocument: 'after' }
    );

    if (!updateResult) {
      // Version conflict - return the latest document
      const latestDoc = await collection.findOne({ slug: req.params.slug });
      if (!latestDoc) {
        return res.status(404).json({ error: 'Document not found' });
      }
      return res.status(409).json(latestDoc);
    }

    res.status(200).json(updateResult);
  } catch (error) {
    next(error);
  }
});

// DELETE /api/documents/:slug
router.delete('/:slug', authenticateToken, async (req, res, next) => {
  try {
    const db = getDb();
    const collection = db.collection('documents');

    const result = await collection.deleteOne({ slug: req.params.slug });

    if (result.deletedCount === 0) {
      return res.status(404).json({ error: 'Document not found' });
    }

    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

module.exports = router;
