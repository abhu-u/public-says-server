import express from 'express';
import BlacklistedWord from '../models/BlacklistedWord.js';
import Comment from '../models/Comment.js';
import Article from '../models/Article.js';
import Poll from '../models/Poll.js';
import Vote from '../models/Vote.js';
import AbuseReport from '../models/AbuseReport.js';
import { parsePagination, paginatedResponse } from '../utils/paginate.js';
import { requireAuth, optionalAuth } from '../utils/auth.js';
import { requireAdmin } from '../utils/adminAuth.js';

const router = express.Router();

const PRESET_WORDS = [
  { word: 'spam', language: 'en' },
  { word: 'scam', language: 'en' },
  { word: 'fraud', language: 'en' },
  { word: 'idiot', language: 'en' },
  { word: 'stupid', language: 'en' },
  { word: 'abuse', language: 'en' },
  { word: 'hate', language: 'en' },
  { word: 'fake', language: 'en' },
  { word: 'बकवास', language: 'hi' },
  { word: 'मूर्ख', language: 'hi' },
  { word: 'धोखा', language: 'hi' },
  { word: 'फर्जी', language: 'hi' },
  { word: 'गाली', language: 'hi' },
];

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Match complete words (Unicode-aware for English, Hindi/Devanagari, etc.)
 * Includes combining marks (\p{M}) so Hindi matras are treated as part of the word.
 */
function findMatchedBlacklistedWords(text, blacklistDocs) {
  if (!text || !blacklistDocs.length) return [];
  const matched = [];
  for (const entry of blacklistDocs) {
    const escaped = escapeRegex(entry.word);
    const regex = new RegExp(`(?<![\\p{L}\\p{N}\\p{M}])${escaped}(?![\\p{L}\\p{N}\\p{M}])`, 'iu');
    if (regex.test(text)) {
      matched.push(entry.word);
    }
  }
  return matched;
}

/* ─── Blacklisted Words ─── */

// GET /api/moderation/blacklist
router.get('/blacklist', requireAdmin, async (req, res, next) => {
  try {
    const { language, search } = req.query;
    const filter = {};
    if (language && ['en', 'hi', 'other'].includes(language)) {
      filter.language = language;
    }
    if (search && search.trim()) {
      filter.word = new RegExp(escapeRegex(search.trim().toLowerCase()), 'i');
    }
    const pagination = parsePagination(req.query);
    const total = await BlacklistedWord.countDocuments(filter);
    let query = BlacklistedWord.find(filter).sort({ createdAt: -1 });
    if (pagination) query = query.skip(pagination.skip).limit(pagination.limit);
    const words = await query.lean();
    if (pagination) return res.json(paginatedResponse(words, total, pagination));
    res.json(words);
  } catch (err) {
    next(err);
  }
});

// POST /api/moderation/blacklist
router.post('/blacklist', requireAdmin, async (req, res, next) => {
  try {
    const { word, language = 'en' } = req.body;
    const cleaned = String(word || '').trim().toLowerCase();
    if (!cleaned) {
      return res.status(400).json({ error: 'Word is required' });
    }
    const lang = ['en', 'hi', 'other'].includes(language) ? language : 'en';

    const existing = await BlacklistedWord.findOne({ word: cleaned, language: lang });
    if (existing) {
      return res.status(409).json({ error: `"${cleaned}" is already in the blacklist` });
    }

    const created = await BlacklistedWord.create({ word: cleaned, language: lang });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

// POST /api/moderation/blacklist/presets
router.post('/blacklist/presets', requireAdmin, async (req, res, next) => {
  try {
    let added = 0;
    for (const item of PRESET_WORDS) {
      const result = await BlacklistedWord.updateOne(
        { word: item.word.toLowerCase(), language: item.language },
        { $setOnInsert: { word: item.word.toLowerCase(), language: item.language } },
        { upsert: true }
      );
      if (result.upsertedCount > 0) added += 1;
    }
    const words = await BlacklistedWord.find().sort({ createdAt: -1 }).lean();
    res.json({ added, total: words.length, words });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/moderation/blacklist/:id
router.delete('/blacklist/:id', requireAdmin, async (req, res, next) => {
  try {
    const deleted = await BlacklistedWord.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Blacklisted word not found' });
    }
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

/* ─── Comments & Moderation History ─── */

// GET /api/moderation/comments - List moderated comments (auto_filtered & admin_removed)
router.get('/comments', requireAdmin, async (req, res, next) => {
  try {
    const { type, status, search } = req.query;
    const filter = {
      moderationStatus: { $in: ['auto_filtered', 'admin_removed'] },
    };

    if (type === 'automatic' || type === 'manual') {
      filter.moderationType = type;
    }
    if (status === 'auto_filtered' || status === 'admin_removed') {
      filter.moderationStatus = status;
    }
    if (search && search.trim()) {
      const regex = new RegExp(escapeRegex(search.trim()), 'i');
      const matchingArticles = await Article.find({ title: regex }).select('_id').lean();
      const orClauses = [{ content: regex }, { authorName: regex }, { matchedWords: regex }];
      if (matchingArticles.length > 0) {
        orClauses.push({ articleId: { $in: matchingArticles.map((a) => a._id) } });
      }
      filter.$or = orClauses;
    }

    const pagination = parsePagination(req.query);
    const total = await Comment.countDocuments(filter);

    let query = Comment.find(filter)
      .populate('articleId', 'title slug status')
      .sort({ moderatedAt: -1, createdAt: -1 });
    if (pagination) query = query.skip(pagination.skip).limit(pagination.limit);

    const comments = await query.lean();
    if (pagination) return res.json(paginatedResponse(comments, total, pagination));
    res.json(comments);
  } catch (err) {
    next(err);
  }
});

// GET /api/moderation/articles/:articleId/comments - List active comments for an article
router.get('/articles/:articleId/comments', optionalAuth, async (req, res, next) => {
  try {
    const [article, comments] = await Promise.all([
      Article.findById(req.params.articleId).select('_id pollId').lean(),
      Comment.find({
        articleId: req.params.articleId,
        moderationStatus: 'active',
      })
        .populate('userId', 'username name')
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    let currentVoteMap = new Map();
    let optionTextMap = new Map();

    if (article?.pollId) {
      const userIds = comments
        .map((c) => (c.userId && typeof c.userId === 'object' ? c.userId._id : c.userId))
        .filter(Boolean);
      const [poll, currentVotes] = await Promise.all([
        Poll.findById(article.pollId).select('options').lean(),
        userIds.length > 0
          ? Vote.find({ pollId: article.pollId, userId: { $in: userIds } }).lean()
          : Promise.resolve([]),
      ]);
      if (poll?.options) {
        optionTextMap = new Map(poll.options.map((o) => [String(o._id), o.text]));
      }
      currentVoteMap = new Map(currentVotes.map((v) => [String(v.userId), v]));
    }

    const sanitized = comments.map((c) => {
      const commentUserObj = c.userId && typeof c.userId === 'object' ? c.userId : null;
      const commentUserIdStr = commentUserObj ? String(commentUserObj._id) : c.userId ? String(c.userId) : '';
      let currentVotedOptionText = null;
      if (commentUserIdStr && currentVoteMap.has(commentUserIdStr)) {
        const curVote = currentVoteMap.get(commentUserIdStr);
        if (String(curVote.optionId) !== String(c.votedOptionIdAtPost || '')) {
          currentVotedOptionText = optionTextMap.get(String(curVote.optionId)) || null;
        }
      }
      const isOwnComment = Boolean(
        req.user?._id && commentUserIdStr && commentUserIdStr === String(req.user._id)
      );
      const resolvedAuthorName = commentUserObj?.username || c.authorName || commentUserObj?.name || 'Reader';
      const { userId: _uid, ...rest } = c;
      return {
        ...rest,
        authorName: c.isAnonymous ? 'Anonymous' : resolvedAuthorName,
        currentVotedOptionText,
        isOwnComment,
      };
    });

    res.json(sanitized);
  } catch (err) {
    next(err);
  }
});

// POST /api/moderation/articles/:articleId/comments - Post comment (registered users only, with auto-moderation)
router.post('/articles/:articleId/comments', requireAuth, async (req, res, next) => {
  try {
    const article = await Article.findById(req.params.articleId).select('_id title pollId').lean();
    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }

    const { content, isAnonymous = false } = req.body;
    if (!content || !String(content).trim()) {
      return res.status(400).json({ error: 'Comment content is required' });
    }

    let votedOptionIdAtPost = null;
    let votedOptionTextAtPost = 'Not voted';
    if (article.pollId) {
      const [poll, vote] = await Promise.all([
        Poll.findById(article.pollId).select('options').lean(),
        Vote.findOne({
          pollId: article.pollId,
          $or: [{ userId: req.user._id }, { voterKey: `user_${req.user._id}` }],
        }).lean(),
      ]);
      if (vote && poll?.options) {
        const opt = poll.options.find((o) => String(o._id) === String(vote.optionId));
        if (opt) {
          votedOptionIdAtPost = opt._id;
          votedOptionTextAtPost = opt.text;
        }
      }
    }

    const blacklist = await BlacklistedWord.find().select('word').lean();
    const matchedWords = findMatchedBlacklistedWords(String(content), blacklist);
    const isFiltered = matchedWords.length > 0;

    const comment = await Comment.create({
      articleId: article._id,
      userId: req.user._id,
      authorName: req.user.username || req.user.name || 'Reader',
      isAnonymous: Boolean(isAnonymous),
      votedOptionIdAtPost,
      votedOptionTextAtPost,
      content: String(content).trim(),
      moderationStatus: isFiltered ? 'auto_filtered' : 'active',
      moderationType: isFiltered ? 'automatic' : 'none',
      matchedWords,
      moderatedAt: isFiltered ? new Date() : null,
      moderatedBy: null,
    });

    const out = comment.toObject();
    delete out.userId;
    if (out.isAnonymous) out.authorName = 'Anonymous';
    out.isOwnComment = true;

    res.status(201).json({
      filtered: isFiltered,
      comment: isFiltered ? null : out,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/moderation/report - Report abuse on an article or comment (requires sign-in)
router.post('/report', requireAuth, async (req, res, next) => {
  try {
    const { targetType, targetId, articleId = null, reason } = req.body || {};
    if (!['article', 'comment'].includes(targetType) || !targetId) {
      return res.status(400).json({ error: 'Valid targetType and targetId are required' });
    }
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ error: 'Please provide a reason for reporting' });
    }
    if (targetType === 'comment' && req.user?._id) {
      const targetComment = await Comment.findById(targetId).select('userId').lean();
      if (targetComment?.userId && String(targetComment.userId) === String(req.user._id)) {
        return res.status(400).json({ error: 'You cannot report your own comment' });
      }
    }
    const report = await AbuseReport.create({
      targetType,
      targetId,
      articleId,
      reason: String(reason).trim(),
      reportedBy: req.user?._id || null,
    });
    res.status(201).json({ reported: true, report });
  } catch (err) {
    next(err);
  }
});

// GET /api/moderation/reports - List abuse reports for admin (with comment & reporter details)
router.get('/reports', requireAdmin, async (_req, res, next) => {
  try {
    const reports = await AbuseReport.find()
      .populate('articleId', 'title slug status')
      .populate('reportedBy', 'name phone email')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    const commentIds = reports
      .filter((r) => r.targetType === 'comment' && r.targetId)
      .map((r) => r.targetId);

    const comments =
      commentIds.length > 0
        ? await Comment.find({ _id: { $in: commentIds } })
            .select('_id content authorName moderationStatus')
            .lean()
        : [];
    const commentMap = new Map(comments.map((c) => [String(c._id), c]));

    const enriched = reports.map((r) => ({
      ...r,
      targetComment:
        r.targetType === 'comment' ? commentMap.get(String(r.targetId)) || null : null,
    }));

    res.json(enriched);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/moderation/reports/:id - Take straightforward moderation action ('remove' | 'keep')
router.patch('/reports/:id', requireAdmin, async (req, res, next) => {
  try {
    const { action, status } = req.body || {};
    let resolvedStatus = status;
    if (action === 'remove') resolvedStatus = 'reviewed';
    else if (action === 'keep') resolvedStatus = 'dismissed';

    if (!['pending', 'reviewed', 'dismissed'].includes(resolvedStatus)) {
      return res.status(400).json({ error: 'Invalid report action' });
    }

    const report = await AbuseReport.findById(req.params.id);
    if (!report) return res.status(404).json({ error: 'Report not found' });

    if (resolvedStatus === 'reviewed') {
      if (report.targetType === 'comment' && report.targetId) {
        await Comment.updateOne(
          { _id: report.targetId, moderationStatus: { $ne: 'permanently_deleted' } },
          {
            $set: {
              moderationStatus: 'admin_removed',
              moderationType: 'manual',
              moderatedAt: new Date(),
              moderatedBy: req.admin?.name || 'Admin',
            },
          }
        );
      } else if (report.targetType === 'article' && report.targetId) {
        await Article.updateOne({ _id: report.targetId }, { $set: { status: 'Draft' } });
      }
    }

    report.status = resolvedStatus;
    await report.save();

    const updated = await AbuseReport.findById(report._id)
      .populate('articleId', 'title slug status')
      .populate('reportedBy', 'name phone email')
      .lean();

    const targetComment =
      updated.targetType === 'comment' && updated.targetId
        ? await Comment.findById(updated.targetId)
            .select('_id content authorName moderationStatus')
            .lean()
        : null;

    res.json({ ...updated, targetComment });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/moderation/comments/:id/remove - Manual removal by administrator
router.patch('/comments/:id/remove', requireAdmin, async (req, res, next) => {
  try {
    const comment = await Comment.findById(req.params.id);
    if (!comment || comment.moderationStatus === 'permanently_deleted') {
      return res.status(404).json({ error: 'Comment not found' });
    }

    const adminName = String(req.body?.adminName || 'Admin').trim() || 'Admin';
    comment.moderationStatus = 'admin_removed';
    comment.moderationType = 'manual';
    comment.moderatedAt = new Date();
    comment.moderatedBy = adminName;

    await comment.save();
    const populated = await Comment.findById(comment._id)
      .populate('articleId', 'title slug status')
      .lean();

    res.json(populated);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/moderation/comments/:id - Permanently delete moderation record from history
router.delete('/comments/:id', requireAdmin, async (req, res, next) => {
  try {
    const comment = await Comment.findById(req.params.id);
    if (!comment) {
      return res.status(404).json({ error: 'Moderation record not found' });
    }

    // Soft-delete to permanently_deleted status to preserve audit integrity
    comment.moderationStatus = 'permanently_deleted';
    await comment.save();

    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

export default router;

