import express from 'express';
import mongoose from 'mongoose';
import Poll from '../models/Poll.js';
import Article from '../models/Article.js';
import Vote from '../models/Vote.js';
import VoteEvent from '../models/VoteEvent.js';
import Event from '../models/Event.js';
import { parsePagination, paginatedResponse } from '../utils/paginate.js';
import { optionalAuth, requireAuth } from '../utils/auth.js';

const router = express.Router();

// Normalize options and resolve correctOptionId from either correctOptionId or correctOptionIndex
function buildPollPayload(body) {
  const {
    question,
    options = [],
    status = 'Active',
    votingSettings = {},
    correctAnswerConfig = {},
    eventId = null,
  } = body;

  const cleanOptions = options
    .map((opt) => {
      const text = typeof opt === 'string' ? opt : opt?.text;
      if (!text || !String(text).trim()) return null;
      const _id =
        typeof opt === 'object' && opt?._id && mongoose.isValidObjectId(opt._id)
          ? new mongoose.Types.ObjectId(opt._id)
          : new mongoose.Types.ObjectId();
      return { _id, text: String(text).trim() };
    })
    .filter(Boolean);

  let resolvedCorrectId = null;
  const revealMode = correctAnswerConfig.revealMode || 'none';

  if (revealMode !== 'none') {
    if (
      typeof correctAnswerConfig.correctOptionIndex === 'number' &&
      cleanOptions[correctAnswerConfig.correctOptionIndex]
    ) {
      resolvedCorrectId = cleanOptions[correctAnswerConfig.correctOptionIndex]._id;
    } else if (
      correctAnswerConfig.correctOptionId &&
      cleanOptions.some((o) => String(o._id) === String(correctAnswerConfig.correctOptionId))
    ) {
      resolvedCorrectId = new mongoose.Types.ObjectId(correctAnswerConfig.correctOptionId);
    }
  }

  return {
    question: String(question || '').trim(),
    options: cleanOptions,
    status,
    votingSettings: {
      showResultsImmediately:
        votingSettings.showResultsImmediately !== undefined
          ? Boolean(votingSettings.showResultsImmediately)
          : true,
      allowEditVote: Boolean(votingSettings.allowEditVote),
      closesAt: votingSettings.closesAt ? new Date(votingSettings.closesAt) : null,
      minVotesToShowCharts:
        votingSettings.minVotesToShowCharts !== undefined &&
        votingSettings.minVotesToShowCharts !== null &&
        votingSettings.minVotesToShowCharts !== ''
          ? Math.max(0, parseInt(votingSettings.minVotesToShowCharts, 10) || 0)
          : null,
    },
    correctAnswerConfig: {
      correctOptionId: resolvedCorrectId,
      revealMode,
      revealAt:
        revealMode === 'scheduled' && correctAnswerConfig.revealAt
          ? new Date(correctAnswerConfig.revealAt)
          : null,
    },
    eventId: eventId && mongoose.isValidObjectId(eventId) ? eventId : null,
  };
}

/**
 * Compute whether chart data (vote counts/percentages) should be visible.
 *
 * Rules:
 *  - minVotesToShowCharts is null/undefined/0  → always visible
 *  - minVotesToShowCharts is N > 0            → visible only when totalVotes >= N
 *
 * The `isAdmin` flag bypasses the threshold so the admin panel always sees full data.
 */
function computeChartsVisible(poll, totalVotes, isAdmin = false) {
  if (isAdmin) return true;
  const min = poll.votingSettings?.minVotesToShowCharts;
  if (min === null || min === undefined || min === 0) return true;
  return totalVotes >= min;
}

/**
 * Strip per-option vote counts from options array when charts are hidden.
 * Returns a sanitised copy — the raw DB document is never mutated.
 */
function sanitiseOptions(options, chartsVisible) {
  if (chartsVisible) return options;
  return options.map(({ votes: _votes, ...rest }) => rest);
}

// GET /api/polls - List polls with linked articles, vote counts, and optional pagination
router.get('/', async (req, res, next) => {
  try {
    const { search, status, revealMode } = req.query;
    const filter = {};

    if (status) filter.status = status;
    if (revealMode) filter['correctAnswerConfig.revealMode'] = revealMode;
    if (search && search.trim()) {
      const regex = new RegExp(search.trim(), 'i');
      filter.$or = [{ question: regex }, { 'options.text': regex }];
    }

    const pagination = parsePagination(req.query);
    const total = await Poll.countDocuments(filter);

    let query = Poll.find(filter)
      .populate('eventId', 'name eventDate categoryIds')
      .sort({ createdAt: -1 });

    if (pagination) {
      query = query.skip(pagination.skip).limit(pagination.limit);
    }

    const polls = await query.lean();
    const pollIds = polls.map((p) => p._id);

    const [linkedArticles, voteAgg] = await Promise.all([
      Article.find({ pollId: { $in: pollIds } })
        .select('_id title status pollId')
        .lean(),
      Vote.aggregate([
        { $match: { pollId: { $in: pollIds } } },
        { $group: { _id: '$pollId', totalVotes: { $sum: 1 } } },
      ]),
    ]);

    const articlesByPoll = new Map();
    for (const art of linkedArticles) {
      const key = String(art.pollId);
      if (!articlesByPoll.has(key)) articlesByPoll.set(key, []);
      articlesByPoll.get(key).push({ _id: art._id, title: art.title, status: art.status });
    }

    const votesByPoll = new Map(voteAgg.map((v) => [String(v._id), v.totalVotes]));

    const result = polls.map((poll) => {
      const totalVotes = votesByPoll.get(String(poll._id)) || 0;
      // Admin list route — always pass isAdmin=true so full data is visible
      const chartsVisible = computeChartsVisible(poll, totalVotes, true);
      return {
        ...poll,
        linkedArticles: articlesByPoll.get(String(poll._id)) || [],
        totalVotes,
        chartsVisible,
        linkedEvent: poll.eventId || null,
      };
    });

    if (pagination) {
      return res.json(paginatedResponse(result, total, pagination));
    }
    res.json(result);
  } catch (err) {
    next(err);
  }
});

async function buildSinglePollResponse(poll, { isAdmin = false, user = null, voterKey = null } = {}) {
  const effectiveKey = user ? `user_${user._id}` : voterKey;

  const [linkedArticles, optionVotes, userVote, myVoteHistory] = await Promise.all([
    Article.find({ pollId: poll._id }).select('_id title status categoryId slug').lean(),
    Vote.aggregate([
      { $match: { pollId: poll._id } },
      { $group: { _id: '$optionId', count: { $sum: 1 } } },
    ]),
    effectiveKey
      ? Vote.findOne({ pollId: poll._id, voterKey: effectiveKey }).lean()
      : Promise.resolve(null),
    user
      ? VoteEvent.find({ pollId: poll._id, userId: user._id }).sort({ createdAt: -1 }).lean()
      : Promise.resolve([]),
  ]);

  const countMap = new Map(optionVotes.map((v) => [String(v._id), v.count]));
  const optionsWithCounts = poll.options.map((opt) => ({
    ...opt,
    votes: countMap.get(String(opt._id)) || 0,
  }));

  const totalVotes = optionVotes.reduce((sum, v) => sum + v.count, 0);
  const chartsVisible = computeChartsVisible(poll, totalVotes, isAdmin);
  const optionsOut = sanitiseOptions(optionsWithCounts, chartsVisible);

  // Location comparison (e.g. "You are with 62% of voters in Maharashtra")
  let locationComparison = null;
  if (chartsVisible && userVote && user?.location) {
    const locVotes = await Vote.find({
      pollId: poll._id,
      location: new RegExp(`^${user.location.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
    })
      .select('optionId')
      .lean();
    if (locVotes.length > 0) {
      const sameCount = locVotes.filter(
        (v) => String(v.optionId) === String(userVote.optionId)
      ).length;
      locationComparison = {
        location: user.location,
        percentage: Math.round((sameCount / locVotes.length) * 100),
        totalInLocation: locVotes.length,
      };
    }
  }

  // Determine if correct answer should be revealed to public caller
  const mode = poll.correctAnswerConfig?.revealMode || 'none';
  const revealAt = poll.correctAnswerConfig?.revealAt ? new Date(poll.correctAnswerConfig.revealAt) : null;
  const isAnswerRevealed =
    isAdmin ||
    (mode === 'immediate' && Boolean(userVote)) ||
    (mode === 'scheduled' && revealAt && new Date() >= revealAt);

  const correctAnswerConfig = isAnswerRevealed
    ? poll.correctAnswerConfig
    : {
        revealMode: mode,
        revealAt: poll.correctAnswerConfig?.revealAt || null,
        correctOptionId: null,
      };

  return {
    ...poll,
    options: optionsOut,
    correctAnswerConfig,
    linkedArticles,
    linkedEvent: poll.eventId || null,
    totalVotes: chartsVisible ? totalVotes : null,
    chartsVisible,
    chartsHidden: !chartsVisible,
    userVoteOptionId: userVote ? String(userVote.optionId) : null,
    isAnswerRevealed,
    myVoteHistory,
    locationComparison,
  };
}

// GET /api/polls/:id - Get single poll with linked articles & option vote breakdown
router.get('/:id', optionalAuth, async (req, res, next) => {
  try {
    const poll = await Poll.findById(req.params.id)
      .populate('eventId', 'name eventDate categoryIds')
      .lean();
    if (!poll) {
      return res.status(404).json({ error: 'Poll not found' });
    }

    const isAdmin = req.query.admin === 'true';
    const voterKey = req.query.voterKey ? String(req.query.voterKey) : null;
    const response = await buildSinglePollResponse(poll, {
      isAdmin,
      user: req.user || null,
      voterKey,
    });
    res.json(response);
  } catch (err) {
    next(err);
  }
});

// POST /api/polls/:id/vote - Submit or change a vote (requires verified user; appends immutable VoteEvent)
router.post('/:id/vote', requireAuth, async (req, res, next) => {
  try {
    const poll = await Poll.findById(req.params.id)
      .populate('eventId', 'name eventDate categoryIds')
      .lean();
    if (!poll) {
      return res.status(404).json({ error: 'Poll not found' });
    }

    if (poll.status !== 'Active') {
      return res.status(400).json({ error: 'This poll is not currently active' });
    }
    if (poll.votingSettings?.closesAt && new Date() > new Date(poll.votingSettings.closesAt)) {
      return res.status(400).json({ error: 'Voting has closed for this poll' });
    }

    const { optionId, reason = '' } = req.body;
    if (!optionId) {
      return res.status(400).json({ error: 'optionId is required' });
    }

    const matchedOption = poll.options.find((o) => String(o._id) === String(optionId));
    if (!matchedOption) {
      return res.status(400).json({ error: 'Invalid poll option' });
    }

    const voterKey = `user_${req.user._id}`;
    const existing = await Vote.findOne({ pollId: poll._id, voterKey });
    if (existing) {
      if (!poll.votingSettings?.allowEditVote) {
        return res.status(409).json({ error: 'You have already voted on this poll' });
      }
      existing.optionId = matchedOption._id;
      existing.location = req.user.location || '';
      await existing.save();
    } else {
      await Vote.create({
        pollId: poll._id,
        optionId: matchedOption._id,
        voterKey,
        userId: req.user._id,
        location: req.user.location || '',
      });
    }

    // Append immutable timestamped vote event (never overwritten)
    await VoteEvent.create({
      pollId: poll._id,
      userId: req.user._id,
      optionId: matchedOption._id,
      optionText: matchedOption.text,
      reason: String(reason || '').trim().slice(0, 300),
      location: req.user.location || '',
      isChange: Boolean(existing),
    });

    // Update user voting streak & badges
    const now = new Date();
    const last = req.user.lastVotedAt ? new Date(req.user.lastVotedAt) : null;
    if (!last) {
      req.user.streakCount = 1;
    } else {
      const diffDays = Math.floor((now - last) / (1000 * 60 * 60 * 24));
      if (diffDays === 1) req.user.streakCount = (req.user.streakCount || 0) + 1;
      else if (diffDays > 1) req.user.streakCount = 1;
    }
    req.user.lastVotedAt = now;
    const badgeSet = new Set(req.user.badges || []);
    badgeSet.add('First Vote');
    if (req.user.streakCount >= 7) badgeSet.add('7-Day Streak');
    req.user.badges = [...badgeSet];
    await req.user.save();

    const response = await buildSinglePollResponse(poll, {
      isAdmin: false,
      user: req.user,
    });
    res.json(response);
  } catch (err) {
    next(err);
  }
});

// POST /api/polls - Create poll
router.post('/', async (req, res, next) => {
  try {
    const payload = buildPollPayload(req.body);
    if (!payload.question) {
      return res.status(400).json({ error: 'Poll question is required' });
    }
    if (payload.options.length < 2) {
      return res.status(400).json({ error: 'At least 2 non-empty options are required' });
    }
    if (
      payload.correctAnswerConfig.revealMode !== 'none' &&
      !payload.correctAnswerConfig.correctOptionId
    ) {
      return res.status(400).json({
        error: 'Please select which option is the correct answer',
      });
    }
    if (
      payload.correctAnswerConfig.revealMode === 'scheduled' &&
      !payload.correctAnswerConfig.revealAt
    ) {
      return res.status(400).json({
        error: 'Please set a reveal date and time for scheduled correct answer',
      });
    }

    const poll = await Poll.create(payload);
    const linkedEvent = payload.eventId
      ? await Event.findById(payload.eventId).select('_id name eventDate').lean()
      : null;
    res.status(201).json({ ...poll.toObject(), linkedArticles: [], totalVotes: 0, linkedEvent });
  } catch (err) {
    next(err);
  }
});

// PUT /api/polls/:id - Update poll
router.put('/:id', async (req, res, next) => {
  try {
    const existing = await Poll.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Poll not found' });
    }

    const payload = buildPollPayload(req.body);
    if (!payload.question) {
      return res.status(400).json({ error: 'Poll question is required' });
    }
    if (payload.options.length < 2) {
      return res.status(400).json({ error: 'At least 2 non-empty options are required' });
    }
    if (
      payload.correctAnswerConfig.revealMode !== 'none' &&
      !payload.correctAnswerConfig.correctOptionId
    ) {
      return res.status(400).json({
        error: 'Please select which option is the correct answer',
      });
    }
    if (
      payload.correctAnswerConfig.revealMode === 'scheduled' &&
      !payload.correctAnswerConfig.revealAt
    ) {
      return res.status(400).json({
        error: 'Please set a reveal date and time for scheduled correct answer',
      });
    }

    existing.question = payload.question;
    existing.options = payload.options;
    existing.status = payload.status;
    existing.votingSettings = payload.votingSettings;
    existing.correctAnswerConfig = payload.correctAnswerConfig;
    existing.eventId = payload.eventId || null;

    await existing.save();

    const [linkedArticles, linkedEvent] = await Promise.all([
      Article.find({ pollId: existing._id }).select('_id title status').lean(),
      existing.eventId
        ? Event.findById(existing.eventId).select('_id name eventDate').lean()
        : Promise.resolve(null),
    ]);
    const totalVotes = await Vote.countDocuments({ pollId: existing._id });

    res.json({ ...existing.toObject(), linkedArticles, totalVotes, linkedEvent });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/polls/:id - Delete poll & unlink from articles
router.delete('/:id', async (req, res, next) => {
  try {
    const poll = await Poll.findById(req.params.id);
    if (!poll) {
      return res.status(404).json({ error: 'Poll not found' });
    }

    await Promise.all([
      Article.updateMany({ pollId: poll._id }, { $set: { pollId: null } }),
      Vote.deleteMany({ pollId: poll._id }),
      poll.deleteOne(),
    ]);

    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

export default router;

