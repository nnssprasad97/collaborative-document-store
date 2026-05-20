const express = require('express');
const { getDb } = require('../db');

const router = express.Router();

// GET /api/search
router.get('/', async (req, res, next) => {
  try {
    const { q, tags, page = 1, limit = 20 } = req.query;

    if (!q) {
      return res.status(400).json({ error: 'Search query "q" is required' });
    }

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const skip = (pageNum - 1) * limitNum;

    const db = getDb();
    const collection = db.collection('documents');

    const query = { $text: { $search: q } };

    if (tags) {
      const tagArray = tags.split(',').map(t => t.trim()).filter(Boolean);
      if (tagArray.length > 0) {
        query.tags = { $all: tagArray };
      }
    }

    // Get total count for pagination metadata
    const total = await collection.countDocuments(query);

    const results = await collection.find(
      query,
      { projection: { score: { $meta: 'textScore' } } }
    )
      .sort({ score: { $meta: 'textScore' } })
      .skip(skip)
      .limit(limitNum)
      .toArray();

    res.status(200).json({
      results,
      total,
      page: pageNum,
      limit: limitNum
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
