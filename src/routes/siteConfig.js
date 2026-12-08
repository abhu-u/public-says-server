import express from 'express';
import SiteConfig from '../models/SiteConfig.js';
import Article from '../models/Article.js';
import Event from '../models/Event.js';
import { optionalAuth } from '../utils/auth.js';
import { optionalAdminAuth, requireAdmin } from '../utils/adminAuth.js';
import { enrichArticlesWithPollStats } from '../utils/enrichArticles.js';

const router = express.Router();

// GET /api/site-config/homepage
router.get('/homepage', optionalAuth, optionalAdminAuth, async (req, res, next) => {
  try {
    const isAdmin = req.query.admin === 'true' && Boolean(req.admin);
    let config = await SiteConfig.findOne({ key: 'homepage' }).lean();
    if (!config) {
      config = {
        key: 'homepage',
        heroCount: 5,
        heroArticleIds: [],
        rhsArticleIds: [],
        categoryHighlights: [],
        categoryPopular: [],
        highlightedEventId: null,
      };
    }

    const allIds = [
      ...(config.heroArticleIds || []),
      ...(config.rhsArticleIds || []),
      ...(config.categoryHighlights || []).flatMap((ch) => ch.articleIds || []),
      ...(config.categoryPopular || []).flatMap((ch) => ch.articleIds || []),
    ].filter(Boolean);

    const articleQuery = { _id: { $in: allIds } };
    if (!isAdmin) articleQuery.status = 'Published';

    const [rawArticles, highlightedEvent] = await Promise.all([
      allIds.length > 0
        ? Article.find(articleQuery)
            .populate('categoryId', 'name slug')
            .populate('pollId', 'question status options votingSettings correctAnswerConfig')
            .lean()
        : Promise.resolve([]),
      config.highlightedEventId
        ? Event.findById(config.highlightedEventId)
            .select('_id name customTitle slug heroImage description eventDate endDate pollIds pollId')
            .lean()
        : Promise.resolve(null),
    ]);

    const enriched = await enrichArticlesWithPollStats(rawArticles, req.user?._id);
    const articleMap = new Map(enriched.map((a) => [String(a._id), a]));

    const heroArticles = (config.heroArticleIds || [])
      .map((id) => (id ? articleMap.get(String(id)) : null))
      .filter(Boolean)
      .slice(0, config.heroCount || 5);

    const rhsArticles = (config.rhsArticleIds || [])
      .slice(0, 4)
      .map((id) => (id ? articleMap.get(String(id)) || null : null));

    const categoryHighlights = (config.categoryHighlights || []).map((ch) => ({
      categoryId: ch.categoryId,
      articles: (ch.articleIds || [])
        .slice(0, 4)
        .map((id) => (id ? articleMap.get(String(id)) || null : null)),
    }));

    const categoryPopular = (config.categoryPopular || []).map((ch) => ({
      categoryId: ch.categoryId,
      articles: (ch.articleIds || [])
        .slice(0, 3)
        .map((id) => (id ? articleMap.get(String(id)) || null : null)),
    }));

    res.json({
      heroCount: config.heroCount || 5,
      heroArticleIds: (config.heroArticleIds || []).filter(Boolean).map(String),
      rhsArticleIds: (config.rhsArticleIds || []).map((id) => (id ? String(id) : null)),
      categoryHighlights,
      categoryPopular,
      heroArticles,
      rhsArticles,
      highlightedEventId: config.highlightedEventId ? String(config.highlightedEventId) : null,
      highlightedEvent: highlightedEvent || null,
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/site-config/homepage
router.put('/homepage', requireAdmin, async (req, res, next) => {
  try {
    const {
      heroCount = 5,
      heroArticleIds = [],
      rhsArticleIds = [],
      categoryHighlights = [],
      categoryPopular = [],
      highlightedEventId = null,
    } = req.body || {};

    const clampedCount = Math.min(5, Math.max(4, parseInt(heroCount, 10) || 5));

    const updated = await SiteConfig.findOneAndUpdate(
      { key: 'homepage' },
      {
        $set: {
          key: 'homepage',
          heroCount: clampedCount,
          heroArticleIds: Array.isArray(heroArticleIds) ? heroArticleIds.slice(0, 5) : [],
          rhsArticleIds: Array.isArray(rhsArticleIds) ? rhsArticleIds.slice(0, 4) : [],
          categoryHighlights: Array.isArray(categoryHighlights)
            ? categoryHighlights.map((ch) => ({
                categoryId: ch.categoryId,
                articleIds: Array.isArray(ch.articleIds) ? ch.articleIds.slice(0, 4) : [],
              }))
            : [],
          categoryPopular: Array.isArray(categoryPopular)
            ? categoryPopular.map((ch) => ({
                categoryId: ch.categoryId,
                articleIds: Array.isArray(ch.articleIds) ? ch.articleIds.slice(0, 3) : [],
              }))
            : [],
          highlightedEventId: highlightedEventId || null,
        },
      },
      { upsert: true, new: true }
    ).lean();

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;

