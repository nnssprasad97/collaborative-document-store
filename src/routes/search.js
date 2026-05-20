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

    const matchStage = { $text: { $search: q } };

    if (tags) {
      const tagArray = tags.split(',').map(t => t.trim()).filter(Boolean);
      if (tagArray.length > 0) {
        matchStage.tags = { $all: tagArray };
      }
    }

    // Single round-trip using $facet: get both paginated results and total count together
    const pipeline = [
      { $match: matchStage },
      { $addFields: { score: { $meta: 'textScore' } } },
      { $sort: { score: -1 } },
      {
        $facet: {
          results: [
            { $skip: skip },
            { $limit: limitNum }
          ],
          totalCount: [
            { $count: 'count' }
          ]
        }
      }
    ];

    const [facetResult] = await collection.aggregate(pipeline).toArray();

    const results = facetResult.results || [];
    const total = facetResult.totalCount.length > 0 ? facetResult.totalCount[0].count : 0;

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
