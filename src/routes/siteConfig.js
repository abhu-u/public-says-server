import express from 'express';
import SiteConfig from '../models/SiteConfig.js';
import Article from '../models/Article.js';
import Vote from '../models/Vote.js';
import Comment from '../models/Comment.js';

const router = express.Router();

async function enrichArticlesWithPollStats(articles) {
  if (!articles || articles.length === 0) return [];
  const articleIds = articles.map((a) => a._id);
  const pollIds = [...new Set(articles.map((a) => a.pollId?._id).filter(Boolean))];

  const [commentAgg, voteAgg] = await Promise.all([
    Comment.aggregate([
      { $match: { articleId: { $in: articleIds }, moderationStatus: 'active' } },
      { $group: { _id: '$articleId', count: { $sum: 1 } } },
    ]),
    pollIds.length > 0
      ? Vote.aggregate([
          { $match: { pollId: { $in: pollIds } } },
          { $group: { _id: { pollId: '$pollId', optionId: '$optionId' }, count: { $sum: 1 } } },
        ])
      : Promise.resolve([]),
  ]);

  const commentMap = new Map(commentAgg.map((c) => [String(c._id), c.count]));
  const pollVotesMap = new Map();
  for (const v of voteAgg) {
    const pid = String(v._id.pollId);
    if (!pollVotesMap.has(pid)) pollVotesMap.set(pid, new Map());
    pollVotesMap.get(pid).set(String(v._id.optionId), v.count);
  }

  return articles.map((art) => {
    const commentCount = commentMap.get(String(art._id)) || 0;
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
}

// GET /api/site-config/homepage
router.get('/homepage', async (_req, res, next) => {
  try {
    let config = await SiteConfig.findOne({ key: 'homepage' }).lean();
    if (!config) {
      config = {
        key: 'homepage',
        heroCount: 5,
        heroArticleIds: [],
        rhsArticleIds: [],
        categoryHighlights: [],
      };
    }

    const allIds = [
      ...(config.heroArticleIds || []),
      ...(config.rhsArticleIds || []),
      ...(config.categoryHighlights || []).flatMap((ch) => ch.articleIds || []),
      ...(config.categoryPopular || []).flatMap((ch) => ch.articleIds || []),
    ].filter(Boolean);

    const rawArticles =
      allIds.length > 0
        ? await Article.find({ _id: { $in: allIds } })
            .populate('categoryId', 'name slug')
            .populate('pollId', 'question status options votingSettings')
            .lean()
        : [];

    const enriched = await enrichArticlesWithPollStats(rawArticles);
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
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/site-config/homepage
router.put('/homepage', async (req, res, next) => {
  try {
    const {
      heroCount = 5,
      heroArticleIds = [],
      rhsArticleIds = [],
      categoryHighlights = [],
      categoryPopular = [],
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

