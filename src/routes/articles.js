import express from 'express';
import mongoose from 'mongoose';
import Article from '../models/Article.js';
import Category from '../models/Category.js';
import Poll from '../models/Poll.js';
import Vote from '../models/Vote.js';
import Comment from '../models/Comment.js';
import { generateUniqueSlug } from '../utils/slugify.js';
import { parsePagination, paginatedResponse } from '../utils/paginate.js';
import { optionalAuth } from '../utils/auth.js';
import { optionalAdminAuth, requireAdmin } from '../utils/adminAuth.js';
import { enrichArticlesWithPollStats } from '../utils/enrichArticles.js';
import { recordViewEvent } from '../utils/trackView.js';
import {
  buildCacheKey,
  getCachedResponse,
  invalidatePublicCache,
  setCachedResponse,
} from '../utils/responseCache.js';

const router = express.Router();

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Strip any embedded <img> tags from article body HTML (per requirement: no body images)
function sanitizeArticleBody(html) {
  if (!html) return '';
  return String(html).replace(/<img\b[^>]*>/gi, '');
}

// GET /api/articles/tags - Distinct tags across all articles
router.get('/tags', async (req, res, next) => {
  try {
    const tags = await Article.distinct('tags');
    res.json(tags.filter(Boolean).sort((a, b) => a.localeCompare(b)));
  } catch (err) {
    next(err);
  }
});

// GET /api/articles - List articles with search, filters, sorting & optional pagination
router.get('/', optionalAuth, async (req, res, next) => {
  try {
    const canCache = !req.user && !req.headers['x-admin-authorization'];
    const cacheKey = canCache ? buildCacheKey('articles:', req.query) : null;
    if (cacheKey) {
      const hit = getCachedResponse(cacheKey);
      if (hit) {
        res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
        return res.json(hit);
      }
    }
    res.set('Cache-Control', canCache ? 'public, max-age=30, stale-while-revalidate=60' : 'no-store');
    const { search, categoryId, categorySlug, tag, status, hasPoll, sort, excludeIds } = req.query;
    const filter = {};

    if (categoryId) {
      filter.categoryId = categoryId;
    } else if (categorySlug) {
      const cat = await Category.findOne({ slug: categorySlug }).select('_id').lean();
      if (!cat) {
        const pagination = parsePagination(req.query);
        return res.json(pagination ? paginatedResponse([], 0, pagination) : []);
      }
      filter.categoryId = cat._id;
    }

    if (status) filter.status = status;
    if (tag) filter.tags = tag;
    if (hasPoll === 'true') filter.pollId = { $ne: null };
    if (hasPoll === 'false') filter.pollId = null;

    if (excludeIds) {
      const ids = String(excludeIds)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (ids.length > 0) {
        filter._id = { $nin: ids };
      }
    }

    if (search && search.trim()) {
      const regex = new RegExp(escapeRegex(search.trim()), 'i');
      const matchingPolls = await Poll.find({
        $or: [{ question: regex }, { 'options.text': regex }],
      })
        .select('_id')
        .lean();
      const matchingPollIds = matchingPolls.map((p) => p._id);
      const orClauses = [{ title: regex }, { excerpt: regex }, { tags: regex }];
      if (matchingPollIds.length > 0) {
        orClauses.push({ pollId: { $in: matchingPollIds } });
      }
      filter.$or = orClauses;
    }

    const sortObj = sort === 'popular' ? { views: -1, createdAt: -1 } : { createdAt: -1 };

    const pagination = parsePagination(req.query);
    const total = await Article.countDocuments(filter);

    let query = Article.find(filter)
      .select('-content')
      .populate('categoryId', 'name slug')
      .populate('pollId', 'question status options votingSettings correctAnswerConfig')
      .sort(sortObj);

    if (pagination) {
      query = query.skip(pagination.skip).limit(pagination.limit);
    }

    const articles = await query.lean();
    const enriched = await enrichArticlesWithPollStats(articles, req.user?._id);

    const payload = pagination ? paginatedResponse(enriched, total, pagination) : enriched;
    if (cacheKey) {
      setCachedResponse(cacheKey, payload, 60_000);
    }
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

// GET /api/articles/by-slug/:slug - Get single published article (or Draft/Scheduled for admins only)
router.get('/by-slug/:slug', optionalAuth, optionalAdminAuth, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    const article = await Article.findOne({ slug: req.params.slug })
      .populate('categoryId', 'name slug')
      .populate('pollId', 'question status options votingSettings correctAnswerConfig')
      .lean();

    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }

    const isAdminViewer = Boolean(
      req.admin && ['admin', 'super_admin'].includes(req.admin.role)
    );
    if (article.status !== 'Published' && !isAdminViewer) {
      return res.status(404).json({ error: 'Article not found' });
    }

    const isAdminPreview = req.query.admin === 'true' && isAdminViewer;
    if (article.status === 'Published' && !isAdminPreview && req.query.noTrack !== 'true') {
      await Article.updateOne({ _id: article._id }, { $inc: { views: 1 } });
      article.views = (article.views || 0) + 1;
      recordViewEvent({
        entityType: 'article',
        entityId: article._id,
        categoryId: article.categoryId?._id || article.categoryId || null,
        user: req.user || null,
      });
    }

    const [suggestedArticles, pollArticleCount] = await Promise.all([
      article.tags?.length > 0
        ? Article.find({
            _id: { $ne: article._id },
            status: 'Published',
            tags: { $in: article.tags },
          })
            .populate('categoryId', 'name slug')
            .sort({ views: -1, createdAt: -1 })
            .limit(4)
            .lean()
        : Promise.resolve([]),
      article.pollId?._id
        ? Article.countDocuments({ pollId: article.pollId._id, status: 'Published' })
        : Promise.resolve(0),
    ]);

    res.json({ ...article, pollArticleCount, suggestedArticles });
  } catch (err) {
    next(err);
  }
});

// GET /api/articles/:id - Get single article
router.get('/:id', async (req, res, next) => {
  try {
    const article = await Article.findById(req.params.id)
      .populate('categoryId', 'name slug')
      .populate('pollId', 'question status options votingSettings correctAnswerConfig')
      .lean();

    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }
    res.json(article);
  } catch (err) {
    next(err);
  }
});

// POST /api/articles - Create article
router.post('/', requireAdmin, async (req, res, next) => {
  try {
    const {
      title,
      excerpt = '',
      content = '',
      featuredImage = '',
      featuredImageFit = 'cover',
      featuredImagePosition = '50% 50%',
      heroImage = '',
      heroImageFit = 'cover',
      heroImagePosition = '50% 50%',
      galleryImages = [],
      shareImage = '',
      youtubeUrl = '',
      categoryId,
      tags = [],
      status = 'Draft',
      scheduledAt = null,
      pollId = null,
    } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ error: 'Article title is required' });
    }
    if (status !== 'Draft' && !categoryId) {
      return res.status(400).json({ error: 'Category is required' });
    }

    if (categoryId) {
      const categoryExists = await Category.exists({ _id: categoryId });
      if (!categoryExists) {
        return res.status(400).json({ error: 'Selected category does not exist' });
      }
    }

    if (pollId) {
      const pollExists = await Poll.exists({ _id: pollId });
      if (!pollExists) {
        return res.status(400).json({ error: 'Selected poll does not exist' });
      }
    }

    const slug = await generateUniqueSlug(Article, title);
    const normalizedTags = Array.isArray(tags)
      ? [...new Set(tags.map((t) => String(t).trim()).filter(Boolean))]
      : [];

    const article = await Article.create({
      title: title.trim(),
      slug,
      excerpt: String(excerpt).trim(),
      content: sanitizeArticleBody(content),
      featuredImage: String(featuredImage || '').trim(),
      featuredImageFit: ['contain', 'fill', 'cover'].includes(featuredImageFit)
        ? featuredImageFit
        : 'cover',
      featuredImagePosition: String(featuredImagePosition || '50% 50%').trim() || '50% 50%',
      heroImage: String(heroImage || '').trim(),
      heroImageFit: ['contain', 'fill', 'cover'].includes(heroImageFit)
        ? heroImageFit
        : 'cover',
      heroImagePosition: String(heroImagePosition || '50% 50%').trim() || '50% 50%',
      galleryImages: Array.isArray(galleryImages)
        ? galleryImages.map((u) => String(u || '').trim()).filter(Boolean)
        : [],
      shareImage: String(shareImage || '').trim(),
      youtubeUrl: String(youtubeUrl || '').trim(),
      categoryId: categoryId || null,
      tags: normalizedTags,
      status,
      scheduledAt: status === 'Scheduled' && scheduledAt ? new Date(scheduledAt) : null,
      pollId: pollId || null,
    });

    const populated = await Article.findById(article._id)
      .populate('categoryId', 'name slug')
      .populate('pollId', 'question status options')
      .lean();

    invalidatePublicCache('articles:');
    invalidatePublicCache('site-config:');
    invalidatePublicCache('categories:');
    res.status(201).json(populated);
  } catch (err) {
    next(err);
  }
});

// PUT /api/articles/:id - Update article
router.put('/:id', requireAdmin, async (req, res, next) => {
  try {
    const article = await Article.findById(req.params.id);
    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }

    const {
      title,
      excerpt,
      content,
      featuredImage,
      featuredImageFit,
      featuredImagePosition,
      heroImage,
      heroImageFit,
      heroImagePosition,
      galleryImages,
      shareImage,
      youtubeUrl,
      categoryId,
      tags,
      status,
      scheduledAt,
      pollId,
    } = req.body;

    if (title !== undefined) {
      if (!title.trim()) {
        return res.status(400).json({ error: 'Article title cannot be empty' });
      }
      if (title.trim() !== article.title) {
        article.slug = await generateUniqueSlug(Article, title, article._id);
      }
      article.title = title.trim();
    }

    if (excerpt !== undefined) article.excerpt = String(excerpt).trim();
    if (content !== undefined) article.content = sanitizeArticleBody(content);
    if (featuredImage !== undefined) article.featuredImage = String(featuredImage || '').trim();
    if (featuredImageFit !== undefined && ['contain', 'fill', 'cover'].includes(featuredImageFit)) {
      article.featuredImageFit = featuredImageFit;
    }
    if (featuredImagePosition !== undefined) {
      article.featuredImagePosition = String(featuredImagePosition || '50% 50%').trim() || '50% 50%';
    }
    if (heroImage !== undefined) article.heroImage = String(heroImage || '').trim();
    if (heroImageFit !== undefined && ['contain', 'fill', 'cover'].includes(heroImageFit)) {
      article.heroImageFit = heroImageFit;
    }
    if (heroImagePosition !== undefined) {
      article.heroImagePosition = String(heroImagePosition || '50% 50%').trim() || '50% 50%';
    }
    if (galleryImages !== undefined) {
      article.galleryImages = Array.isArray(galleryImages)
        ? galleryImages.map((u) => String(u || '').trim()).filter(Boolean)
        : [];
    }
    if (shareImage !== undefined) {
      article.shareImage = String(shareImage || '').trim();
    }
    if (youtubeUrl !== undefined) article.youtubeUrl = String(youtubeUrl || '').trim();

    if (categoryId !== undefined) {
      const categoryExists = await Category.exists({ _id: categoryId });
      if (!categoryExists) {
        return res.status(400).json({ error: 'Selected category does not exist' });
      }
      article.categoryId = categoryId;
    }

    if (tags !== undefined) {
      article.tags = Array.isArray(tags)
        ? [...new Set(tags.map((t) => String(t).trim()).filter(Boolean))]
        : [];
    }

    if (status !== undefined) {
      article.status = status;
      article.scheduledAt =
        status === 'Scheduled' && scheduledAt ? new Date(scheduledAt) : null;
    } else if (scheduledAt !== undefined && article.status === 'Scheduled') {
      article.scheduledAt = scheduledAt ? new Date(scheduledAt) : null;
    }

    if (pollId !== undefined) {
      if (pollId) {
        const pollExists = await Poll.exists({ _id: pollId });
        if (!pollExists) {
          return res.status(400).json({ error: 'Selected poll does not exist' });
        }
        article.pollId = pollId;
      } else {
        article.pollId = null;
      }
    }

    await article.save();

    const populated = await Article.findById(article._id)
      .populate('categoryId', 'name slug')
      .populate('pollId', 'question status options')
      .lean();

    invalidatePublicCache('articles:');
    invalidatePublicCache('site-config:');
    invalidatePublicCache('categories:');
    res.json(populated);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/articles/:id - Delete article
router.delete('/:id', requireAdmin, async (req, res, next) => {
  try {
    const article = await Article.findByIdAndDelete(req.params.id);
    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }
    invalidatePublicCache('articles:');
    invalidatePublicCache('site-config:');
    invalidatePublicCache('categories:');
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

export default router;

