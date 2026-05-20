const express = require('express');
const { getDb } = require('../db');

const router = express.Router();

// GET /api/analytics/most-edited
router.get('/most-edited', async (req, res, next) => {
  try {
    const { limit = 10 } = req.query;
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));

    const db = getDb();
    const collection = db.collection('documents');

    const pipeline = [
      {
        $project: {
          slug: 1,
          title: 1,
          editCount: { $size: { $ifNull: ['$revision_history', []] } }
        }
      },
      { $sort: { editCount: -1 } },
      { $limit: limitNum }
    ];

    const results = await collection.aggregate(pipeline).toArray();
    res.status(200).json(results);
  } catch (error) {
    next(error);
  }
});

// GET /api/analytics/tag-cooccurrence
router.get('/tag-cooccurrence', async (req, res, next) => {
  try {
    const { limit = 50 } = req.query;
    const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));

    const db = getDb();
    const collection = db.collection('documents');

    const pipeline = [
      // Only documents with at least 2 tags
      { $match: { 'tags.1': { $exists: true } } },
      // Generate all unique ordered pairs from the tags array
      {
        $project: {
          _id: 0,
          tagPairs: {
            $reduce: {
              input: { $range: [0, { $subtract: [{ $size: '$tags' }, 1] }] },
              initialValue: [],
              in: {
                $concatArrays: [
                  '$$value',
                  {
                    $map: {
                      input: { $range: [{ $add: ['$$this', 1] }, { $size: '$tags' }] },
                      as: 'j',
                      in: [
                        { $arrayElemAt: ['$tags', '$$this'] },
                        { $arrayElemAt: ['$tags', '$$j'] }
                      ]
                    }
                  }
                ]
              }
            }
          }
        }
      },
      { $unwind: '$tagPairs' },
      // Sort pair alphabetically so [a,b] and [b,a] are treated as the same
      {
        $project: {
          pair: {
            $cond: [
              { $lt: [{ $arrayElemAt: ['$tagPairs', 0] }, { $arrayElemAt: ['$tagPairs', 1] }] },
              '$tagPairs',
              [{ $arrayElemAt: ['$tagPairs', 1] }, { $arrayElemAt: ['$tagPairs', 0] }]
            ]
          }
        }
      },
      { $group: { _id: '$pair', count: { $sum: 1 } } },
      { $project: { _id: 0, tags: '$_id', count: 1 } },
      { $sort: { count: -1 } },
      { $limit: limitNum }
    ];

    const results = await collection.aggregate(pipeline).toArray();
    res.status(200).json(results);
  } catch (error) {
    next(error);
  }
});

module.exports = router;
