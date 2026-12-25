import express from 'express';
import SiteConfig from '../models/SiteConfig.js';
import Article from '../models/Article.js';
import Event from '../models/Event.js';
import { optionalAuth } from '../utils/auth.js';
import { optionalAdminAuth, requireAdmin } from '../utils/adminAuth.js';
import { enrichArticlesWithPollStats } from '../utils/enrichArticles.js';
import {
  getCachedResponse,
  invalidatePublicCache,
  setCachedResponse,
} from '../utils/responseCache.js';

const router = express.Router();

// GET /api/site-config/homepage
router.get('/homepage', optionalAuth, optionalAdminAuth, async (req, res, next) => {
  try {
    const isAdmin = req.query.admin === 'true' && Boolean(req.admin);
    const canCache = !req.user && !isAdmin && !req.headers['x-admin-authorization'];
    const cacheKey = canCache ? 'site-config:homepage' : null;
    if (cacheKey) {
      const hit = getCachedResponse(cacheKey);
      if (hit) {
        res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
        return res.json(hit);
      }
    }
    res.set('Cache-Control', canCache ? 'public, max-age=30, stale-while-revalidate=60' : 'no-store');
    let config = await SiteConfig.findOne({ key: 'homepage' }).lean();
    if (!config) {
      config = {
        key: 'homepage',
        heroCount: 5,
        categoryHeroCount: 5,
        categoryHeroCounts: {},
        heroArticleIds: [],
        rhsArticleIds: [],
        categoryHighlights: [],
        categoryPopular: [],
        highlightedEventId: null,
        popularPostsLimit: 10,
      };
    }

    const allIds = [
      ...(config.heroArticleIds || []),
      ...(config.rhsArticleIds || []),
      ...(config.categoryHighlights || []).flatMap((ch) => ch.articleIds || []),
      ...(config.categoryPageHeroes || []).flatMap((ch) => ch.articleIds || []),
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
      .slice(0, 3)
      .map((id) => (id ? articleMap.get(String(id)) || null : null));

    const categoryHighlights = (config.categoryHighlights || []).map((ch) => ({
      categoryId: ch.categoryId,
      articles: (ch.articleIds || [])
        .slice(0, 5)
        .map((id) => (id ? articleMap.get(String(id)) || null : null)),
    }));

    const hasSavedPageHeroes = Array.isArray(config.categoryPageHeroes);
    const categoryPageHeroes = hasSavedPageHeroes
      ? config.categoryPageHeroes.map((ch) => ({
          categoryId: ch.categoryId,
          articles: (ch.articleIds || [])
            .slice(0, 5)
            .map((id) => (id ? articleMap.get(String(id)) || null : null)),
        }))
      : categoryHighlights;

    const categoryPopular = (config.categoryPopular || []).map((ch) => ({
      categoryId: ch.categoryId,
      articles: (ch.articleIds || [])
        .slice(0, 4)
        .map((id) => (id ? articleMap.get(String(id)) || null : null)),
    }));

    const rawCounts =
      config.categoryHeroCounts instanceof Map
        ? Object.fromEntries(config.categoryHeroCounts.entries())
        : config.categoryHeroCounts || {};
    const categoryHeroCounts = {};
    for (const [cid, val] of Object.entries(rawCounts)) {
      const parsed = parseInt(val, 10);
      if (cid && !Number.isNaN(parsed)) {
        categoryHeroCounts[String(cid)] = Math.min(5, Math.max(1, parsed));
      }
    }

    const payload = {
      heroCount: config.heroCount || 5,
      categoryHeroCount: config.categoryHeroCount || 5,
      categoryHeroCounts,
      heroArticleIds: (config.heroArticleIds || []).filter(Boolean).map(String),
      rhsArticleIds: (config.rhsArticleIds || []).map((id) => (id ? String(id) : null)),
      categoryHighlights,
      categoryPageHeroes,
      categoryPopular,
      heroArticles,
      rhsArticles,
      highlightedEventId: config.highlightedEventId ? String(config.highlightedEventId) : null,
      highlightedEvent: highlightedEvent || null,
      popularPostsLimit: config.popularPostsLimit ?? 10,
    };
    if (cacheKey) {
      setCachedResponse(cacheKey, payload, 60_000);
    }
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

// PUT /api/site-config/homepage
router.put('/homepage', requireAdmin, async (req, res, next) => {
  try {
    const {
      heroCount = 5,
      categoryHeroCount = 5,
      categoryHeroCounts = {},
      heroArticleIds = [],
      rhsArticleIds = [],
      categoryHighlights = [],
      categoryPageHeroes = null,
      categoryPopular = [],
      highlightedEventId = null,
      popularPostsLimit = 10,
    } = req.body || {};

    const clampedCount = Math.min(5, Math.max(1, parseInt(heroCount, 10) || 5));
    const clampedCategoryHeroCount = Math.min(5, Math.max(1, parseInt(categoryHeroCount, 10) || 5));
    const clampedPopularLimit = Math.min(25, Math.max(3, parseInt(popularPostsLimit, 10) || 10));
    const sanitizedCatCounts = {};
    if (categoryHeroCounts && typeof categoryHeroCounts === 'object') {
      for (const [cid, val] of Object.entries(categoryHeroCounts)) {
        const parsed = parseInt(val, 10);
        if (cid && !Number.isNaN(parsed)) {
          sanitizedCatCounts[String(cid)] = Math.min(5, Math.max(1, parsed));
        }
      }
    }

    const updated = await SiteConfig.findOneAndUpdate(
      { key: 'homepage' },
      {
        $set: {
          key: 'homepage',
          heroCount: clampedCount,
          categoryHeroCount: clampedCategoryHeroCount,
          categoryHeroCounts: sanitizedCatCounts,
          heroArticleIds: Array.isArray(heroArticleIds) ? heroArticleIds.slice(0, 5) : [],
          rhsArticleIds: Array.isArray(rhsArticleIds) ? rhsArticleIds.slice(0, 3) : [],
          categoryHighlights: Array.isArray(categoryHighlights)
            ? categoryHighlights.map((ch) => ({
                categoryId: ch.categoryId,
                articleIds: Array.isArray(ch.articleIds) ? ch.articleIds.slice(0, 5) : [],
              }))
            : [],
          ...(Array.isArray(categoryPageHeroes)
            ? {
                categoryPageHeroes: categoryPageHeroes.map((ch) => ({
                  categoryId: ch.categoryId,
                  articleIds: Array.isArray(ch.articleIds) ? ch.articleIds.slice(0, 5) : [],
                })),
              }
            : {}),
          categoryPopular: Array.isArray(categoryPopular)
            ? categoryPopular.map((ch) => ({
                categoryId: ch.categoryId,
                articleIds: Array.isArray(ch.articleIds) ? ch.articleIds.slice(0, 4) : [],
              }))
            : [],
          highlightedEventId: highlightedEventId || null,
          popularPostsLimit: clampedPopularLimit,
        },
      },
      { upsert: true, new: true }
    ).lean();

    invalidatePublicCache('site-config:');
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;

