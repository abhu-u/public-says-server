import express from 'express';
import Article from '../models/Article.js';
import Poll from '../models/Poll.js';
import Vote from '../models/Vote.js';
import VoteEvent from '../models/VoteEvent.js';
import Comment from '../models/Comment.js';
import User from '../models/User.js';
import Event from '../models/Event.js';
import Category from '../models/Category.js';

const router = express.Router();

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function buildDistribution(records, field) {
  const counts = new Map();
  let provided = 0;
  for (const r of records) {
    const raw = r?.[field] ? String(r[field]).trim() : '';
    const label = raw || 'Not Provided';
    if (raw) provided += 1;
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  const total = records.length;
  const breakdown = Array.from(counts.entries())
    .map(([label, count]) => ({
      label,
      count,
      percentage: total > 0 ? Math.round((count / total) * 100) : 0,
      isVerified: label !== 'Not Provided',
    }))
    .sort((a, b) => {
      if (a.label === 'Not Provided') return 1;
      if (b.label === 'Not Provided') return -1;
      return b.count - a.count;
    });
  return { total, provided, breakdown };
}

function buildOptionCrossTab(votes, options, field, maxGroups = 10) {
  const groupMap = new Map();
  for (const v of votes) {
    const raw = v.userId?.[field] ? String(v.userId[field]).trim() : '';
    const group = raw || 'Not Provided';
    if (!groupMap.has(group)) {
      groupMap.set(group, { group, isVerified: Boolean(raw), total: 0, optionCounts: new Map() });
    }
    const entry = groupMap.get(group);
    entry.total += 1;
    const optKey = String(v.optionId);
    entry.optionCounts.set(optKey, (entry.optionCounts.get(optKey) || 0) + 1);
  }

  return Array.from(groupMap.values())
    .sort((a, b) => {
      if (a.group === 'Not Provided') return 1;
      if (b.group === 'Not Provided') return -1;
      return b.total - a.total;
    })
    .slice(0, maxGroups)
    .map((entry) => ({
      group: entry.group,
      isVerified: entry.isVerified,
      total: entry.total,
      breakdown: options.map((opt) => {
        const count = entry.optionCounts.get(String(opt._id)) || 0;
        return {
          optionId: opt._id,
          text: opt.text,
          count,
          percentage: entry.total > 0 ? Math.round((count / entry.total) * 100) : 0,
        };
      }),
    }));
}

// GET /api/analytics/overview?from=&to=
router.get('/overview', async (req, res, next) => {
  try {
    const { from, to } = req.query;
    const endDate = to ? new Date(`${to}T23:59:59.999Z`) : new Date();
    const startDate = from
      ? new Date(`${from}T00:00:00.000Z`)
      : new Date(endDate.getTime() - 29 * 24 * 60 * 60 * 1000);

    const dateMatch = { createdAt: { $gte: startDate, $lte: endDate } };

    const [
      totalArticles,
      publishedArticles,
      totalPolls,
      totalVotes,
      totalUsers,
      totalEvents,
      totalComments,
      rangeVotes,
      rangeComments,
      rangeUsers,
      allArticles,
      allPolls,
      allCategories,
      voteAggByPoll,
      commentAggByArticle,
      distinctVoters,
      voteChangeCount,
      reasonVotesCount,
      allUsers,
      events,
    ] = await Promise.all([
      Article.countDocuments(),
      Article.countDocuments({ status: 'Published' }),
      Poll.countDocuments(),
      Vote.countDocuments(),
      User.countDocuments({ role: 'user' }),
      Event.countDocuments(),
      Comment.countDocuments({ moderationStatus: { $ne: 'permanently_deleted' } }),
      Vote.find(dateMatch).select('createdAt').lean(),
      Comment.find({ ...dateMatch, moderationStatus: { $ne: 'permanently_deleted' } })
        .select('createdAt')
        .lean(),
      User.find({ ...dateMatch, role: 'user' }).select('createdAt').lean(),
      Article.find()
        .populate('categoryId', 'name')
        .populate('markerId', 'name color')
        .select('title slug status views categoryId pollId markerId createdAt')
        .lean(),
      Poll.find()
        .populate('markerId', 'name color')
        .populate({
          path: 'eventId',
          select: 'name markerId',
          populate: { path: 'markerId', select: 'name color' },
        })
        .select('question status markerId eventId')
        .lean(),
      Category.find().select('name').lean(),
      Vote.aggregate([{ $group: { _id: '$pollId', votes: { $sum: 1 } } }]),
      Comment.aggregate([
        { $match: { moderationStatus: { $ne: 'permanently_deleted' } } },
        { $group: { _id: '$articleId', count: { $sum: 1 } } },
      ]),
      Vote.distinct('userId'),
      VoteEvent.countDocuments({ isChange: true }),
      Vote.countDocuments({ reason: { $nin: ['', null] } }),
      User.find({ role: 'user' })
        .select('location ageGroup gender authProvider')
        .lean(),
      Event.find()
        .populate('markerId', 'name color')
        .select('name customTitle eventDate markerId')
        .sort({ eventDate: 1 })
        .lean(),
    ]);

    const pollVoteMap = new Map(voteAggByPoll.map((v) => [String(v._id), v.votes]));
    const articleCommentMap = new Map(commentAggByArticle.map((c) => [String(c._id), c.count]));
    const pollMap = new Map(allPolls.map((p) => [String(p._id), p]));

    const topArticles = allArticles
      .filter((a) => a.status === 'Published')
      .sort((a, b) => (b.views || 0) - (a.views || 0))
      .slice(0, 6)
      .map((a) => ({
        ...a,
        commentCount: articleCommentMap.get(String(a._id)) || 0,
        pollVotes: a.pollId ? pollVoteMap.get(String(a.pollId)) || 0 : 0,
      }));

    const topPolls = allPolls
      .map((p) => ({
        ...p,
        votes: pollVoteMap.get(String(p._id)) || 0,
        effectiveMarker: p.markerId || p.eventId?.markerId || null,
      }))
      .sort((a, b) => b.votes - a.votes)
      .slice(0, 6);

    // Engagement funnel & rates
    const totalViews = allArticles.reduce((sum, a) => sum + (a.views || 0), 0);
    const avgViewsPerArticle =
      publishedArticles > 0 ? Math.round(totalViews / publishedArticles) : 0;

    const pollArticles = allArticles.filter((a) => a.pollId);
    const pollArticlesViews = pollArticles.reduce((sum, a) => sum + (a.views || 0), 0);
    const pollArticlesVotes = pollArticles.reduce(
      (sum, a) => sum + (pollVoteMap.get(String(a.pollId)) || 0),
      0
    );
    const voteConversionPct =
      pollArticlesViews > 0
        ? Math.round((pollArticlesVotes / pollArticlesViews) * 1000) / 10
        : 0;

    const activeVotersCount = distinctVoters.length;
    const voterParticipationPct =
      totalUsers > 0 ? Math.round((activeVotersCount / totalUsers) * 1000) / 10 : 0;
    const voteChangeRatePct =
      totalVotes > 0 ? Math.round((voteChangeCount / totalVotes) * 1000) / 10 : 0;
    const reasonRatePct =
      totalVotes > 0 ? Math.round((reasonVotesCount / totalVotes) * 1000) / 10 : 0;
    const completedProfiles = allUsers.filter(
      (u) => String(u.location || '').trim() && String(u.ageGroup || '').trim()
    ).length;
    const profileCompletionPct =
      allUsers.length > 0 ? Math.round((completedProfiles / allUsers.length) * 100) : 0;

    // Category performance breakdown
    const catMap = new Map(
      allCategories.map((c) => [
        String(c._id),
        { _id: c._id, name: c.name, articles: 0, views: 0, pollVotes: 0, comments: 0 },
      ])
    );
    for (const a of allArticles) {
      const cid = a.categoryId?._id ? String(a.categoryId._id) : 'uncategorized';
      if (!catMap.has(cid)) {
        catMap.set(cid, {
          _id: cid,
          name: a.categoryId?.name || 'Uncategorized',
          articles: 0,
          views: 0,
          pollVotes: 0,
          comments: 0,
        });
      }
      const entry = catMap.get(cid);
      entry.articles += 1;
      entry.views += a.views || 0;
      entry.comments += articleCommentMap.get(String(a._id)) || 0;
      if (a.pollId) entry.pollVotes += pollVoteMap.get(String(a.pollId)) || 0;
    }
    const categoryBreakdown = Array.from(catMap.values())
      .filter((c) => c.articles > 0)
      .map((c) => ({
        ...c,
        avgViews: c.articles > 0 ? Math.round(c.views / c.articles) : 0,
      }))
      .sort((a, b) => b.views - a.views);

    // Marker performance breakdown
    const markerMap = new Map();
    const ensureMarker = (m) => {
      if (!m?._id) return null;
      const id = String(m._id);
      if (!markerMap.has(id)) {
        markerMap.set(id, {
          _id: m._id,
          name: m.name,
          color: m.color || '#FF5A00',
          articles: 0,
          polls: 0,
          views: 0,
          votes: 0,
        });
      }
      return markerMap.get(id);
    };
    for (const a of allArticles) {
      const m = ensureMarker(a.markerId);
      if (m) {
        m.articles += 1;
        m.views += a.views || 0;
      }
    }
    for (const p of allPolls) {
      const m = ensureMarker(p.markerId || p.eventId?.markerId);
      if (m) {
        m.polls += 1;
        m.votes += pollVoteMap.get(String(p._id)) || 0;
      }
    }
    const markerBreakdown = Array.from(markerMap.values()).sort((a, b) => b.votes - a.votes);

    // Daily series + Day-of-week & Hourly activity heatmap (from range data)
    const dayMap = new Map();
    const cursor = new Date(startDate);
    cursor.setUTCHours(0, 0, 0, 0);
    const endDay = new Date(endDate);
    endDay.setUTCHours(0, 0, 0, 0);
    while (cursor <= endDay && dayMap.size < 120) {
      const key = cursor.toISOString().slice(0, 10);
      dayMap.set(key, { date: key, votes: 0, comments: 0, users: 0 });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    const byDayOfWeek = DAY_LABELS.map((day) => ({ day, votes: 0, comments: 0, total: 0 }));
    const byHour = Array.from({ length: 24 }, (_, hour) => ({
      hour,
      label: `${String(hour).padStart(2, '0')}:00`,
      votes: 0,
      comments: 0,
      total: 0,
    }));

    for (const v of rangeVotes) {
      const dt = new Date(v.createdAt);
      const k = dt.toISOString().slice(0, 10);
      if (dayMap.has(k)) dayMap.get(k).votes += 1;
      const dow = dt.getUTCDay();
      const hr = dt.getUTCHours();
      byDayOfWeek[dow].votes += 1;
      byDayOfWeek[dow].total += 1;
      byHour[hr].votes += 1;
      byHour[hr].total += 1;
    }
    for (const c of rangeComments) {
      const dt = new Date(c.createdAt);
      const k = dt.toISOString().slice(0, 10);
      if (dayMap.has(k)) dayMap.get(k).comments += 1;
      const dow = dt.getUTCDay();
      const hr = dt.getUTCHours();
      byDayOfWeek[dow].comments += 1;
      byDayOfWeek[dow].total += 1;
      byHour[hr].comments += 1;
      byHour[hr].total += 1;
    }
    for (const u of rangeUsers) {
      const k = new Date(u.createdAt).toISOString().slice(0, 10);
      if (dayMap.has(k)) dayMap.get(k).users += 1;
    }

    const peakDay = [...byDayOfWeek].sort((a, b) => b.total - a.total)[0] || null;
    const peakHour = [...byHour].sort((a, b) => b.total - a.total)[0] || null;

    res.json({
      range: {
        from: startDate.toISOString().slice(0, 10),
        to: endDate.toISOString().slice(0, 10),
      },
      summary: {
        totalArticles,
        publishedArticles,
        totalPolls,
        totalVotes,
        totalUsers,
        totalEvents,
        totalComments,
        totalViews,
        avgViewsPerArticle,
        voteConversionPct,
        activeVotersCount,
        voterParticipationPct,
        voteChangeCount,
        voteChangeRatePct,
        reasonVotesCount,
        reasonRatePct,
        profileCompletionPct,
        rangeVotes: rangeVotes.length,
        rangeComments: rangeComments.length,
        rangeUsers: rangeUsers.length,
      },
      dailySeries: Array.from(dayMap.values()),
      activityHeatmap: {
        byDayOfWeek,
        byHour,
        peakDay: peakDay?.total > 0 ? peakDay.day : null,
        peakHour: peakHour?.total > 0 ? peakHour.label : null,
      },
      topArticles,
      topPolls,
      categoryBreakdown,
      markerBreakdown,
      timelineEvents: events,
      demographics: {
        location: buildDistribution(allUsers, 'location'),
        ageGroup: buildDistribution(allUsers, 'ageGroup'),
        gender: buildDistribution(allUsers, 'gender'),
        authProvider: buildDistribution(allUsers, 'authProvider'),
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/analytics/articles/:id - Article audience insights (demographics from real user data only)
router.get('/articles/:id', async (req, res, next) => {
  try {
    const article = await Article.findById(req.params.id)
      .populate('categoryId', 'name')
      .populate('pollId', 'question status options')
      .populate('markerId', 'name color')
      .lean();
    if (!article) return res.status(404).json({ error: 'Article not found' });

    const [votes, comments] = await Promise.all([
      article.pollId?._id
        ? Vote.find({ pollId: article.pollId._id })
            .populate('userId', 'location ageGroup gender authProvider')
            .lean()
        : Promise.resolve([]),
      Comment.find({ articleId: article._id, moderationStatus: { $ne: 'permanently_deleted' } })
        .populate('userId', 'name location ageGroup gender authProvider')
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    // Deduplicate engaged users by userId
    const userMap = new Map();
    for (const v of votes) {
      if (v.userId?._id) userMap.set(String(v.userId._id), v.userId);
    }
    for (const c of comments) {
      if (c.userId?._id) userMap.set(String(c.userId._id), c.userId);
    }
    const engagedUsers = Array.from(userMap.values());

    const views = article.views || 0;
    const voteConversionPct = views > 0 ? Math.round((votes.length / views) * 1000) / 10 : 0;
    const commentRatePct = views > 0 ? Math.round((comments.length / views) * 1000) / 10 : 0;
    const reasonsCount = votes.filter((v) => String(v.reason || '').trim()).length;

    // Linked poll option breakdown
    let pollBreakdown = null;
    if (article.pollId?._id) {
      const optCounts = new Map();
      for (const v of votes) {
        const k = String(v.optionId);
        optCounts.set(k, (optCounts.get(k) || 0) + 1);
      }
      pollBreakdown = {
        question: article.pollId.question,
        status: article.pollId.status,
        totalVotes: votes.length,
        options: (article.pollId.options || []).map((opt) => {
          const count = optCounts.get(String(opt._id)) || 0;
          return {
            _id: opt._id,
            text: opt.text,
            votes: count,
            percentage: votes.length > 0 ? Math.round((count / votes.length) * 100) : 0,
          };
        }),
      };
    }

    // Last 30 days daily activity for this article
    const now = new Date();
    const start30 = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
    const dayMap = new Map();
    const cDay = new Date(start30);
    cDay.setUTCHours(0, 0, 0, 0);
    const endDay = new Date(now);
    endDay.setUTCHours(0, 0, 0, 0);
    while (cDay <= endDay) {
      dayMap.set(cDay.toISOString().slice(0, 10), {
        date: cDay.toISOString().slice(0, 10),
        votes: 0,
        comments: 0,
      });
      cDay.setUTCDate(cDay.getUTCDate() + 1);
    }
    for (const v of votes) {
      const k = new Date(v.createdAt).toISOString().slice(0, 10);
      if (dayMap.has(k)) dayMap.get(k).votes += 1;
    }
    for (const c of comments) {
      const k = new Date(c.createdAt).toISOString().slice(0, 10);
      if (dayMap.has(k)) dayMap.get(k).comments += 1;
    }

    const recentComments = comments.slice(0, 5).map((c) => ({
      _id: c._id,
      authorName: c.userId?.name || c.authorName || 'Reader',
      content: c.content,
      location: c.userId?.location || '',
      ageGroup: c.userId?.ageGroup || '',
      createdAt: c.createdAt,
    }));

    res.json({
      article: {
        _id: article._id,
        title: article.title,
        slug: article.slug,
        views,
        category: article.categoryId?.name || '',
        marker: article.markerId || null,
        pollQuestion: article.pollId?.question || '',
      },
      engagement: {
        views,
        pollVotes: votes.length,
        comments: comments.length,
        uniqueEngagedUsers: engagedUsers.length,
        voteConversionPct,
        commentRatePct,
        reasonsCount,
      },
      pollBreakdown,
      dailyActivity: Array.from(dayMap.values()),
      recentComments,
      audience: {
        location: buildDistribution(engagedUsers, 'location'),
        ageGroup: buildDistribution(engagedUsers, 'ageGroup'),
        gender: buildDistribution(engagedUsers, 'gender'),
        authProvider: buildDistribution(engagedUsers, 'authProvider'),
      },
      dataNote:
        'Demographic counts reflect only attributes explicitly provided by signed-in users. Google/X/Phone providers do not supply age or gender; missing values are labeled "Not Provided" and never estimated.',
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/analytics/items - Full list of articles & polls with engagement counts
router.get('/items', async (_req, res, next) => {
  try {
    const [articles, polls, voteAgg, commentAgg, voteChangeAgg, reasonAgg] = await Promise.all([
      Article.find()
        .populate('categoryId', 'name')
        .populate('pollId', 'question status')
        .populate('markerId', 'name color')
        .sort({ views: -1, createdAt: -1 })
        .select('title slug status views categoryId pollId markerId createdAt')
        .lean(),
      Poll.find()
        .populate('markerId', 'name color')
        .populate({
          path: 'eventId',
          select: 'name markerId',
          populate: { path: 'markerId', select: 'name color' },
        })
        .sort({ createdAt: -1 })
        .select('question status options markerId eventId createdAt')
        .lean(),
      Vote.aggregate([{ $group: { _id: '$pollId', count: { $sum: 1 } } }]),
      Comment.aggregate([
        { $match: { moderationStatus: { $ne: 'permanently_deleted' } } },
        { $group: { _id: '$articleId', count: { $sum: 1 } } },
      ]),
      VoteEvent.aggregate([
        { $match: { isChange: true } },
        { $group: { _id: '$pollId', count: { $sum: 1 } } },
      ]),
      Vote.aggregate([
        { $match: { reason: { $nin: ['', null] } } },
        { $group: { _id: '$pollId', count: { $sum: 1 } } },
      ]),
    ]);

    const voteMap = new Map(voteAgg.map((v) => [String(v._id), v.count]));
    const commentMap = new Map(commentAgg.map((c) => [String(c._id), c.count]));
    const changeMap = new Map(voteChangeAgg.map((c) => [String(c._id), c.count]));
    const reasonMap = new Map(reasonAgg.map((r) => [String(r._id), r.count]));

    const linkedArticleCountMap = new Map();
    for (const a of articles) {
      if (a.pollId?._id) {
        const pid = String(a.pollId._id);
        linkedArticleCountMap.set(pid, (linkedArticleCountMap.get(pid) || 0) + 1);
      }
    }

    const articleItems = articles.map((a) => {
      const views = a.views || 0;
      const pollVotes = a.pollId?._id ? voteMap.get(String(a.pollId._id)) || 0 : 0;
      const commentCount = commentMap.get(String(a._id)) || 0;
      return {
        ...a,
        commentCount,
        pollVotes,
        voteRatePct: a.pollId?._id && views > 0 ? Math.round((pollVotes / views) * 1000) / 10 : 0,
        commentRatePct: views > 0 ? Math.round((commentCount / views) * 1000) / 10 : 0,
      };
    });

    const pollItems = polls.map((p) => ({
      ...p,
      optionCount: (p.options || []).length,
      totalVotes: voteMap.get(String(p._id)) || 0,
      voteChanges: changeMap.get(String(p._id)) || 0,
      reasonsCount: reasonMap.get(String(p._id)) || 0,
      linkedArticlesCount: linkedArticleCountMap.get(String(p._id)) || 0,
      effectiveMarker: p.markerId || p.eventId?.markerId || null,
    }));

    res.json({ articles: articleItems, polls: pollItems });
  } catch (err) {
    next(err);
  }
});

// GET /api/analytics/polls/:id - Detailed poll performance, cross-tabs & audience demographics
router.get('/polls/:id', async (req, res, next) => {
  try {
    const poll = await Poll.findById(req.params.id)
      .populate('markerId', 'name color')
      .populate({
        path: 'eventId',
        select: 'name markerId',
        populate: { path: 'markerId', select: 'name color' },
      })
      .lean();
    if (!poll) return res.status(404).json({ error: 'Poll not found' });

    const [votes, voteEvents, linkedArticles] = await Promise.all([
      Vote.find({ pollId: poll._id })
        .populate('userId', 'location ageGroup gender authProvider')
        .sort({ createdAt: -1 })
        .lean(),
      VoteEvent.find({ pollId: poll._id }).select('isChange createdAt').lean(),
      Article.find({ pollId: poll._id }).select('title slug views status').lean(),
    ]);

    const optionCounts = new Map();
    const optionTextMap = new Map();
    for (const opt of poll.options || []) {
      optionTextMap.set(String(opt._id), opt.text);
    }
    for (const v of votes) {
      const k = String(v.optionId);
      optionCounts.set(k, (optionCounts.get(k) || 0) + 1);
    }

    const totalVotes = votes.length;
    const voteChanges = voteEvents.filter((e) => e.isChange).length;
    const reasonsVotes = votes.filter((v) => String(v.reason || '').trim());
    const reasonsCount = reasonsVotes.length;

    const options = (poll.options || []).map((opt) => {
      const count = optionCounts.get(String(opt._id)) || 0;
      return {
        _id: opt._id,
        text: opt.text,
        votes: count,
        percentage: totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0,
      };
    });

    const userMap = new Map();
    for (const v of votes) {
      if (v.userId?._id) userMap.set(String(v.userId._id), v.userId);
    }
    const voters = Array.from(userMap.values());

    // Daily vote timeline (last 30 days)
    const now = new Date();
    const start30 = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
    const dayMap = new Map();
    const cDay = new Date(start30);
    cDay.setUTCHours(0, 0, 0, 0);
    const endDay = new Date(now);
    endDay.setUTCHours(0, 0, 0, 0);
    while (cDay <= endDay) {
      const k = cDay.toISOString().slice(0, 10);
      dayMap.set(k, { date: k, votes: 0, changes: 0 });
      cDay.setUTCDate(cDay.getUTCDate() + 1);
    }
    for (const ev of voteEvents) {
      const k = new Date(ev.createdAt).toISOString().slice(0, 10);
      if (dayMap.has(k)) {
        if (ev.isChange) dayMap.get(k).changes += 1;
        else dayMap.get(k).votes += 1;
      }
    }

    // Correct answer accuracy (if configured)
    let correctAnswerInsight = null;
    const correctId = poll.correctAnswerConfig?.correctOptionId;
    if (correctId) {
      const correctVotes = optionCounts.get(String(correctId)) || 0;
      correctAnswerInsight = {
        correctOptionId: correctId,
        correctOptionText: optionTextMap.get(String(correctId)) || 'Official Answer',
        correctVotes,
        totalVotes,
        accuracyPct: totalVotes > 0 ? Math.round((correctVotes / totalVotes) * 1000) / 10 : 0,
      };
    }

    const recentReasons = reasonsVotes.slice(0, 8).map((v) => ({
      _id: v._id,
      optionText: optionTextMap.get(String(v.optionId)) || 'Option',
      reason: v.reason,
      location: v.userId?.location || v.location || '',
      ageGroup: v.userId?.ageGroup || '',
      createdAt: v.createdAt,
    }));

    res.json({
      poll: {
        _id: poll._id,
        question: poll.question,
        status: poll.status,
        marker: poll.markerId || poll.eventId?.markerId || null,
      },
      engagement: {
        totalVotes,
        voteChanges,
        voteChangeRatePct:
          totalVotes > 0 ? Math.round((voteChanges / totalVotes) * 1000) / 10 : 0,
        reasonsCount,
        reasonRatePct:
          totalVotes > 0 ? Math.round((reasonsCount / totalVotes) * 1000) / 10 : 0,
        linkedArticlesCount: linkedArticles.length,
        totalArticleViews: linkedArticles.reduce((s, a) => s + (a.views || 0), 0),
      },
      options,
      correctAnswerInsight,
      dailyTrend: Array.from(dayMap.values()),
      crossTab: {
        byAgeGroup: buildOptionCrossTab(votes, poll.options || [], 'ageGroup', 8),
        byLocation: buildOptionCrossTab(votes, poll.options || [], 'location', 8),
        byGender: buildOptionCrossTab(votes, poll.options || [], 'gender', 5),
      },
      recentReasons,
      linkedArticles,
      audience: {
        location: buildDistribution(voters, 'location'),
        ageGroup: buildDistribution(voters, 'ageGroup'),
        gender: buildDistribution(voters, 'gender'),
        authProvider: buildDistribution(voters, 'authProvider'),
      },
      dataNote:
        'Demographic counts reflect only attributes explicitly provided by signed-in voters. Missing values are labeled "Not Provided" and never estimated.',
    });
  } catch (err) {
    next(err);
  }
});

export default router;
