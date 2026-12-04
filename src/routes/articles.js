import express from 'express';
import Article from '../models/Article.js';
import Category from '../models/Category.js';
import Poll from '../models/Poll.js';
import Vote from '../models/Vote.js';
import Comment from '../models/Comment.js';
import { generateUniqueSlug } from '../utils/slugify.js';
import { parsePagination, paginatedResponse } from '../utils/paginate.js';

const router = express.Router();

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
router.get('/', async (req, res, next) => {
  try {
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
      const regex = new RegExp(search.trim(), 'i');
      filter.$or = [{ title: regex }, { excerpt: regex }, { tags: regex }];
    }

    const sortObj = sort === 'popular' ? { views: -1, createdAt: -1 } : { createdAt: -1 };

    const pagination = parsePagination(req.query);
    const total = await Article.countDocuments(filter);

    let query = Article.find(filter)
      .populate('categoryId', 'name slug')
      .populate('pollId', 'question status options votingSettings')
      .sort(sortObj);

    if (pagination) {
      query = query.skip(pagination.skip).limit(pagination.limit);
    }

    const articles = await query.lean();

    // Enrich with active comment counts & poll vote breakdown (respecting minVotesToShowCharts)
    const articleIds = articles.map((a) => a._id);
    const pollIds = [...new Set(articles.map((a) => a.pollId?._id).filter(Boolean))];

    const [commentAgg, voteAgg] = await Promise.all([
      articleIds.length > 0
        ? Comment.aggregate([
            { $match: { articleId: { $in: articleIds }, moderationStatus: 'active' } },
            { $group: { _id: '$articleId', count: { $sum: 1 } } },
          ])
        : Promise.resolve([]),
      pollIds.length > 0
        ? Vote.aggregate([
            { $match: { pollId: { $in: pollIds } } },
            { $group: { _id: { pollId: '$pollId', optionId: '$optionId' }, count: { $sum: 1 } } },
          ])
        : Promise.resolve([]),
    ]);

    const commentCountMap = new Map(commentAgg.map((c) => [String(c._id), c.count]));
    const pollVotesMap = new Map();
    for (const v of voteAgg) {
      const pid = String(v._id.pollId);
      if (!pollVotesMap.has(pid)) pollVotesMap.set(pid, new Map());
      pollVotesMap.get(pid).set(String(v._id.optionId), v.count);
    }

    const enriched = articles.map((art) => {
      const commentCount = commentCountMap.get(String(art._id)) || 0;
      if (!art.pollId) return { ...art, commentCount };

      const optCounts = pollVotesMap.get(String(art.pollId._id)) || new Map();
      let totalVotes = 0;
      for (const c of optCounts.values()) totalVotes += c;

      const minVotes = art.pollId.votingSettings?.minVotesToShowCharts;
      const chartsVisible = !minVotes || minVotes <= 0 || totalVotes >= minVotes;

      const optionsWithStats = (art.pollId.options || []).map((opt) => {
        const count = optCounts.get(String(opt._id)) || 0;
        const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
        return chartsVisible ? { ...opt, votes: count, percentage: pct } : opt;
      });

      return {
        ...art,
        commentCount,
        pollId: {
          ...art.pollId,
          options: optionsWithStats,
          totalVotes: chartsVisible ? totalVotes : null,
          chartsVisible,
        },
      };
    });

    if (pagination) {
      return res.json(paginatedResponse(enriched, total, pagination));
    }
    res.json(enriched);
  } catch (err) {
    next(err);
  }
});

// GET /api/articles/by-slug/:slug - Get single published/public article by slug + increment views + suggested by tags
router.get('/by-slug/:slug', async (req, res, next) => {
  try {
    const article = await Article.findOneAndUpdate(
      { slug: req.params.slug },
      { $inc: { views: 1 } },
      { new: true }
    )
      .populate('categoryId', 'name slug')
      .populate('pollId', 'question status options votingSettings correctAnswerConfig')
      .lean();

    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }

    let suggestedArticles = [];
    if (article.tags?.length > 0) {
      suggestedArticles = await Article.find({
        _id: { $ne: article._id },
        status: 'Published',
        tags: { $in: article.tags },
      })
        .populate('categoryId', 'name slug')
        .sort({ views: -1, createdAt: -1 })
        .limit(4)
        .lean();
    }

    res.json({ ...article, suggestedArticles });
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
router.post('/', async (req, res, next) => {
  try {
    const {
      title,
      excerpt = '',
      content = '',
      featuredImage = '',
      categoryId,
      tags = [],
      status = 'Draft',
      scheduledAt = null,
      pollId = null,
    } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ error: 'Article title is required' });
    }
    if (!categoryId) {
      return res.status(400).json({ error: 'Category is required' });
    }

    const categoryExists = await Category.exists({ _id: categoryId });
    if (!categoryExists) {
      return res.status(400).json({ error: 'Selected category does not exist' });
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
      categoryId,
      tags: normalizedTags,
      status,
      scheduledAt: status === 'Scheduled' && scheduledAt ? new Date(scheduledAt) : null,
      pollId: pollId || null,
    });

    const populated = await Article.findById(article._id)
      .populate('categoryId', 'name slug')
      .populate('pollId', 'question status options')
      .lean();

    res.status(201).json(populated);
  } catch (err) {
    next(err);
  }
});

// PUT /api/articles/:id - Update article
router.put('/:id', async (req, res, next) => {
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

    res.json(populated);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/articles/:id - Delete article
router.delete('/:id', async (req, res, next) => {
  try {
    const article = await Article.findByIdAndDelete(req.params.id);
    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

export default router;

