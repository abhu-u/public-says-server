import express from 'express';
import mongoose from 'mongoose';
import Poll from '../models/Poll.js';
import Article from '../models/Article.js';
import Vote from '../models/Vote.js';
import VoteEvent from '../models/VoteEvent.js';
import Event from '../models/Event.js';
import EventMarker from '../models/EventMarker.js';
import User from '../models/User.js';
import { parsePagination, paginatedResponse } from '../utils/paginate.js';
import { optionalAuth, requireAuth } from '../utils/auth.js';
import { optionalAdminAuth, requireAdmin } from '../utils/adminAuth.js';
import {
  computeAnswerRevealed,
  computeChartsVisible,
  computeResultsVisible,
  getResultsVisibilityMode,
} from '../utils/pollVisibility.js';
import { recordViewEvent } from '../utils/trackView.js';
import { invalidatePublicCache } from '../utils/responseCache.js';

const router = express.Router();

// Normalize options and resolve correctOptionId from either correctOptionId or correctOptionIndex
function extractPollLinkedEvents(poll) {
  const seen = new Set();
  const out = [];
  const rawList = [
    ...(Array.isArray(poll.eventIds) ? poll.eventIds : []),
    ...(poll.eventId ? [poll.eventId] : []),
  ];
  for (const ev of rawList) {
    if (!ev || typeof ev !== 'object' || !ev._id) continue;
    const idStr = String(ev._id);
    if (seen.has(idStr)) continue;
    seen.add(idStr);
    out.push(ev);
  }
  return out;
}

async function syncPollEvents(pollId, newEventIds = []) {
  const newIdStrs = newEventIds.map((id) => String(id));
  await Promise.all([
    Event.updateMany(
      { pollIds: pollId, _id: { $nin: newEventIds } },
      { $pull: { pollIds: pollId } }
    ),
    Event.updateMany(
      { pollId, _id: { $nin: newEventIds } },
      { $set: { pollId: null } }
    ),
    ...(newIdStrs.length > 0
      ? [
          Event.updateMany(
            { _id: { $in: newEventIds } },
            { $addToSet: { pollIds: pollId } }
          ),
        ]
      : []),
  ]);
}

function buildPollPayload(body, existingOptions = []) {
  const {
    question,
    options = [],
    status = 'Active',
    votingSettings = {},
    correctAnswerConfig = {},
    eventId = null,
    eventIds = [],
  } = body;

  const existingById = new Map();
  const existingByText = new Map();
  for (const prevOpt of existingOptions || []) {
    if (!prevOpt?._id) continue;
    existingById.set(String(prevOpt._id), prevOpt._id);
    const norm = String(prevOpt.text || '').trim().toLowerCase();
    if (norm && !existingByText.has(norm)) existingByText.set(norm, prevOpt._id);
  }

  const cleanOptions = options
    .map((opt) => {
      const text = typeof opt === 'string' ? opt : opt?.text;
      if (!text || !String(text).trim()) return null;
      const trimmed = String(text).trim();
      let _id = null;
      if (typeof opt === 'object' && opt?._id && mongoose.isValidObjectId(opt._id)) {
        _id = new mongoose.Types.ObjectId(opt._id);
      } else if (existingByText.has(trimmed.toLowerCase())) {
        _id = new mongoose.Types.ObjectId(existingByText.get(trimmed.toLowerCase()));
      } else {
        _id = new mongoose.Types.ObjectId();
      }
      return { _id, text: trimmed };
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

  const resultsVisibility =
    votingSettings.resultsVisibility ||
    (votingSettings.showResultsImmediately === false ? 'after_close' : 'immediate');
  const resultsVisibleAt =
    resultsVisibility === 'scheduled' && votingSettings.resultsVisibleAt
      ? new Date(votingSettings.resultsVisibleAt)
      : null;

  const rawEventIds = [
    ...(Array.isArray(eventIds) ? eventIds : []),
    ...(eventId ? [eventId] : []),
  ];
  const seenEventIds = new Set();
  const cleanEventIds = [];
  for (const eid of rawEventIds) {
    const val = typeof eid === 'object' && eid?._id ? eid._id : eid;
    if (!val || !mongoose.isValidObjectId(val)) continue;
    const str = String(val);
    if (seenEventIds.has(str)) continue;
    seenEventIds.add(str);
    cleanEventIds.push(new mongoose.Types.ObjectId(str));
  }

  return {
    question: String(question || '').trim(),
    options: cleanOptions,
    status,
    votingSettings: {
      showResultsImmediately: resultsVisibility === 'immediate',
      resultsVisibility,
      resultsVisibleAt,
      allowEditVote: Boolean(votingSettings.allowEditVote),
      closesAt: votingSettings.closesAt ? new Date(votingSettings.closesAt) : null,
      chartsDisabled: Boolean(votingSettings.chartsDisabled),
      minVotesToShowCharts:
        !votingSettings.chartsDisabled &&
        votingSettings.minVotesToShowCharts !== undefined &&
        votingSettings.minVotesToShowCharts !== null &&
        votingSettings.minVotesToShowCharts !== ''
          ? Math.max(0, parseInt(votingSettings.minVotesToShowCharts, 10) || 0)
          : null,
      showInsightsToViewers: !votingSettings.chartsDisabled,
    },
    correctAnswerConfig: {
      correctOptionId: resolvedCorrectId,
      revealMode,
      revealAt:
        revealMode === 'scheduled' && correctAnswerConfig.revealAt
          ? new Date(correctAnswerConfig.revealAt)
          : null,
    },
    eventIds: cleanEventIds,
    eventId: cleanEventIds[0] || null,
  };
}

function validatePollPayload(payload) {
  if (!payload.question) return 'Poll question is required';
  if (payload.status !== 'Draft' && payload.options.length < 2) {
    return 'At least 2 non-empty options are required';
  }
  if (
    payload.votingSettings.resultsVisibility === 'scheduled' &&
    !payload.votingSettings.resultsVisibleAt
  ) {
    return 'Please set a date and time for scheduled results visibility';
  }
  if (
    payload.correctAnswerConfig.revealMode !== 'none' &&
    !payload.correctAnswerConfig.correctOptionId
  ) {
    return 'Please select which option is the correct answer';
  }
  if (
    payload.correctAnswerConfig.revealMode === 'scheduled' &&
    !payload.correctAnswerConfig.revealAt
  ) {
    return 'Please set a reveal date and time for scheduled correct answer';
  }
  return null;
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
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      const [matchingArticles, matchingEvents] = await Promise.all([
        Article.find({ title: regex }).select('pollId').lean(),
        Event.find({ $or: [{ name: regex }, { customTitle: regex }] })
          .select('_id pollIds pollId')
          .lean(),
      ]);
      const orClauses = [{ question: regex }, { 'options.text': regex }];
      const artPollIds = matchingArticles.map((a) => a.pollId).filter(Boolean);
      const evPollIds = [];
      const evIds = [];
      for (const ev of matchingEvents) {
        evIds.push(ev._id);
        if (Array.isArray(ev.pollIds)) evPollIds.push(...ev.pollIds);
        if (ev.pollId) evPollIds.push(ev.pollId);
      }
      const combinedPollIds = [...artPollIds, ...evPollIds].filter(Boolean);
      if (combinedPollIds.length > 0) {
        orClauses.push({ _id: { $in: combinedPollIds } });
      }
      if (evIds.length > 0) {
        orClauses.push({ eventIds: { $in: evIds } }, { eventId: { $in: evIds } });
      }
      filter.$or = orClauses;
    }

    const pagination = parsePagination(req.query);
    const total = await Poll.countDocuments(filter);

    let query = Poll.find(filter)
      .populate('eventIds', 'name slug eventDate categoryIds')
      .populate('eventId', 'name slug eventDate categoryIds')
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
      const linkedEvents = extractPollLinkedEvents(poll);
      return {
        ...poll,
        linkedArticles: articlesByPoll.get(String(poll._id)) || [],
        totalVotes,
        chartsVisible,
        linkedEvents,
        linkedEvent: linkedEvents[0] || null,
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
  const userVoteQuery = user
    ? {
        pollId: poll._id,
        $or: [{ userId: user._id }, { voterKey: `user_${user._id}` }],
      }
    : effectiveKey
    ? { pollId: poll._id, voterKey: effectiveKey }
    : null;

  const [linkedArticles, optionVotes, userVote, myVoteHistory] = await Promise.all([
    Article.find({ pollId: poll._id }).select('_id title status categoryId slug').lean(),
    Vote.aggregate([
      { $match: { pollId: poll._id } },
      { $group: { _id: '$optionId', count: { $sum: 1 } } },
    ]),
    userVoteQuery ? Vote.findOne(userVoteQuery).lean() : Promise.resolve(null),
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
  const resultsVisible = computeResultsVisible(poll, isAdmin);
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
  const hasCorrectAnswer =
    mode !== 'none' || Boolean(poll.correctAnswerConfig?.correctOptionId);
  const isAnswerRevealed = computeAnswerRevealed(poll, Boolean(userVote), isAdmin);

  const correctAnswerConfig = isAnswerRevealed
    ? poll.correctAnswerConfig
    : {
        revealMode: mode,
        revealAt: poll.correctAnswerConfig?.revealAt || null,
        correctOptionId: null,
      };

  const linkedEvents = extractPollLinkedEvents(poll);

  return {
    ...poll,
    options: optionsOut,
    correctAnswerConfig,
    isPredictionPoll: hasCorrectAnswer,
    linkedArticles,
    linkedEvents,
    linkedEvent: linkedEvents[0] || null,
    totalVotes: chartsVisible ? totalVotes : null,
    resultsVisible,
    resultsHidden: !resultsVisible,
    chartsVisible,
    chartsHidden: !chartsVisible,
    userVoteOptionId: userVote ? String(userVote.optionId) : null,
    isAnswerRevealed,
    myVoteHistory,
    locationComparison,
  };
}

function aggregateDemographicDimension(records, getLabel, pollOptions, orderList = null) {
  const buckets = new Map();
  let knownTotal = 0;

  for (const rec of records) {
    const rawLabel = getLabel(rec);
    const trimmed = typeof rawLabel === 'string' ? rawLabel.trim() : '';
    if (!trimmed) continue;

    const key = orderList ? trimmed : trimmed.toLowerCase();
    if (!buckets.has(key)) {
      buckets.set(key, {
        label: trimmed,
        total: 0,
        counts: new Map(pollOptions.map((o) => [String(o._id), 0])),
      });
    }
    const bucket = buckets.get(key);
    if (!bucket.counts.has(rec.optionId)) continue;
    bucket.total += 1;
    knownTotal += 1;
    bucket.counts.set(rec.optionId, (bucket.counts.get(rec.optionId) || 0) + 1);
  }

  const orderIdx = orderList ? new Map(orderList.map((v, i) => [v, i])) : null;
  const rows = [...buckets.values()].map((b) => {
    let topOptionId = null;
    let topOptionText = '';
    let topCount = -1;

    const breakdown = pollOptions.map((o) => {
      const oid = String(o._id);
      const count = b.counts.get(oid) || 0;
      const pct = b.total > 0 ? Math.round((count / b.total) * 100) : 0;
      if (count > topCount) {
        topCount = count;
        topOptionId = oid;
        topOptionText = o.text;
      }
      return { optionId: oid, text: o.text, count, pct };
    });

    return {
      label: b.label,
      total: b.total,
      sharePct: knownTotal > 0 ? Math.round((b.total / knownTotal) * 100) : 0,
      topOptionId,
      topOptionText,
      topOptionPct: b.total > 0 && topCount > 0 ? Math.round((topCount / b.total) * 100) : 0,
      breakdown,
    };
  });

  rows.sort((a, b) => {
    if (orderIdx) {
      const ia = orderIdx.has(a.label) ? orderIdx.get(a.label) : 999;
      const ib = orderIdx.has(b.label) ? orderIdx.get(b.label) : 999;
      if (ia !== ib) return ia - ib;
    }
    return b.total - a.total;
  });

  return { knownTotal, rows };
}

function buildPollFacts({
  optionsSummary,
  finalTotal,
  timeline,
  crowdSummary,
  switchPairs,
  locations,
  ageGroups,
  genders,
}) {
  const facts = [];
  if (finalTotal <= 0) return facts;

  // 1. Margin & Leader Signal
  const rankedOpts = [...optionsSummary].sort((a, b) => b.currentVotes - a.currentVotes);
  if (rankedOpts.length >= 2) {
    const [first, second] = rankedOpts;
    const gap = first.currentPct - second.currentPct;
    if (gap <= 5) {
      facts.push({
        id: 'margin',
        tag: 'Close Race',
        title: `Neck-and-neck at ${first.currentPct}% vs ${second.currentPct}%`,
        detail: `Only ${gap} percentage point${gap === 1 ? '' : 's'} separate "${first.text}" and "${second.text}".`,
        tone: 'pink',
      });
    } else if (gap >= 25) {
      facts.push({
        id: 'margin',
        tag: 'Consensus',
        title: `"${first.text}" commands a ${gap}-pt lead`,
        detail: `${first.currentPct}% of all voters (${first.currentVotes}) back the leading choice over "${second.text}" (${second.currentPct}%).`,
        tone: 'brand',
      });
    } else {
      facts.push({
        id: 'margin',
        tag: 'Lead Margin',
        title: `"${first.text}" leads by ${gap} pts`,
        detail: `Holding ${first.currentPct}% (${first.currentVotes} votes) ahead of "${second.text}" at ${second.currentPct}%.`,
        tone: 'brand',
      });
    }
  }

  // 2. Conviction & Mind-Changes
  const convictionPct =
    crowdSummary.totalUniqueVoters > 0
      ? Math.max(
          0,
          Math.round(
            ((crowdSummary.totalUniqueVoters - crowdSummary.switchersTotal) /
              crowdSummary.totalUniqueVoters) *
              100
          )
        )
      : 100;
  if (switchPairs.length > 0) {
    const topFlow = switchPairs[0];
    facts.push({
      id: 'conviction',
      tag: 'Mind Changes',
      title: `${convictionPct}% stuck with their first pick`,
      detail: `${crowdSummary.switchersTotal} voter${crowdSummary.switchersTotal === 1 ? '' : 's'} switched choices—most commonly from "${topFlow.fromText}" to "${topFlow.toText}" (${topFlow.count}).`,
      tone: 'navy',
    });
  } else {
    facts.push({
      id: 'conviction',
      tag: 'Voter Conviction',
      title: '100% locked-in sentiment so far',
      detail: `All ${crowdSummary.totalUniqueVoters} voters have kept their original choice without switching.`,
      tone: 'navy',
    });
  }

  // 3. Regional Divergence or Top Hub
  if (locations.rows.length >= 2) {
    const [topLoc, secondLoc] = locations.rows;
    if (topLoc.topOptionId && secondLoc.topOptionId && topLoc.topOptionId !== secondLoc.topOptionId) {
      facts.push({
        id: 'region-split',
        tag: 'Regional Split',
        title: `${topLoc.label} & ${secondLoc.label} disagree`,
        detail: `${topLoc.label} favors "${topLoc.topOptionText}" (${topLoc.topOptionPct}%), while ${secondLoc.label} leans "${secondLoc.topOptionText}" (${secondLoc.topOptionPct}%).`,
        tone: 'pink',
      });
    } else {
      facts.push({
        id: 'region-hub',
        tag: 'Top Region',
        title: `${topLoc.label} leads participation (${topLoc.sharePct}%)`,
        detail: `${topLoc.total} votes across ${locations.rows.length} region${locations.rows.length === 1 ? '' : 's'}, with ${topLoc.topOptionPct}% backing "${topLoc.topOptionText}".`,
        tone: 'navy',
      });
    }
  } else if (locations.rows.length === 1) {
    const onlyLoc = locations.rows[0];
    facts.push({
      id: 'region-hub',
      tag: 'Regional Pulse',
      title: `${onlyLoc.label} leans ${onlyLoc.topOptionPct}% "${onlyLoc.topOptionText}"`,
      detail: `${onlyLoc.total} location-tagged vote${onlyLoc.total === 1 ? '' : 's'} recorded from ${onlyLoc.label}.`,
      tone: 'navy',
    });
  }

  // 4. Generational Lens (Age Group divergence or largest cohort)
  if (ageGroups.rows.length >= 2) {
    const sortedAge = [...ageGroups.rows].sort((a, b) => b.total - a.total);
    const largestAge = sortedAge[0];
    const leadOptId = rankedOpts[0]?._id;
    let minAge = null;
    let maxAge = null;
    let maxSpread = -1;

    if (leadOptId) {
      for (const a of ageGroups.rows) {
        if (a.total < 2) continue;
        const pct = a.breakdown.find((x) => x.optionId === leadOptId)?.pct ?? 0;
        if (!minAge || pct < minAge.pct) minAge = { ...a, pct };
        if (!maxAge || pct > maxAge.pct) maxAge = { ...a, pct };
      }
      if (minAge && maxAge) maxSpread = maxAge.pct - minAge.pct;
    }

    if (maxSpread >= 15 && minAge.label !== maxAge.label) {
      facts.push({
        id: 'age-split',
        tag: 'Generational Gap',
        title: `${maxSpread}-pt swing between ${maxAge.label} & ${minAge.label}`,
        detail: `"${rankedOpts[0].text}" wins ${maxAge.pct}% among ages ${maxAge.label} vs. ${minAge.pct}% among ages ${minAge.label}.`,
        tone: 'brand',
      });
    } else {
      facts.push({
        id: 'age-top',
        tag: 'Largest Cohort',
        title: `Ages ${largestAge.label} drive ${largestAge.sharePct}% of votes`,
        detail: `${largestAge.topOptionPct}% of voters aged ${largestAge.label} picked "${largestAge.topOptionText}".`,
        tone: 'brand',
      });
    }
  }

  // 5. Peak Turnout Day
  const activeDays = (timeline || []).filter((d) => d.newVoters > 0);
  if (activeDays.length > 0) {
    const peakDay = activeDays.reduce((best, d) => (d.newVoters > best.newVoters ? d : best), activeDays[0]);
    const peakDateLabel = new Date(`${peakDay.date}T00:00:00Z`).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
    const evSuffix =
      peakDay.events?.length > 0 ? ` alongside "${peakDay.events[0].title}"` : '';
    facts.push({
      id: 'peak-day',
      tag: 'Peak Momentum',
      title: `${peakDay.newVoters} new votes on ${peakDateLabel}`,
      detail: `Highest single-day turnout in this poll${evSuffix}.`,
      tone: 'navy',
    });
  }

  // 6. Gender alignment / divergence (when >= 2 groups with >= 2 votes)
  const substantialGenders = genders.rows.filter((g) => g.total >= 2);
  if (substantialGenders.length >= 2 && rankedOpts[0]?._id) {
    const leadId = rankedOpts[0]._id;
    const withLead = substantialGenders.map((g) => ({
      ...g,
      leadPct: g.breakdown.find((b) => b.optionId === leadId)?.pct ?? 0,
    }));
    withLead.sort((a, b) => b.leadPct - a.leadPct);
    const topG = withLead[0];
    const lowG = withLead[withLead.length - 1];
    const diff = topG.leadPct - lowG.leadPct;
    if (diff >= 12) {
      facts.push({
        id: 'gender-gap',
        tag: 'Gender Lens',
        title: `${topG.label} vs. ${lowG.label}: ${diff}-pt difference`,
        detail: `"${rankedOpts[0].text}" draws ${topG.leadPct}% support from ${topG.label} voters compared to ${lowG.leadPct}% from ${lowG.label} voters.`,
        tone: 'pink',
      });
    }
  }

  return facts.slice(0, 6);
}

// GET /api/polls/:id/analytics - Vote share trend, switch flow, new vs switchers & event markers
router.get('/:id/analytics', optionalAuth, optionalAdminAuth, async (req, res, next) => {
  try {
    const poll = await Poll.findById(req.params.id).lean();
    if (!poll) {
      return res.status(404).json({ error: 'Poll not found' });
    }

    const isAdmin = req.query.admin === 'true' && Boolean(req.admin);
    const totalVotes = await Vote.countDocuments({ pollId: poll._id });
    const resultsVisible = computeResultsVisible(poll, isAdmin);
    const chartsVisible = computeChartsVisible(poll, totalVotes, isAdmin);

    if (!isAdmin && (!resultsVisible || !chartsVisible)) {
      return res.json({
        hidden: true,
        resultsVisible,
        chartsVisible,
        insightsDisabled: Boolean(poll.votingSettings?.chartsDisabled),
        chartsDisabled: Boolean(poll.votingSettings?.chartsDisabled),
        minVotesToShowCharts: poll.votingSettings?.minVotesToShowCharts || null,
        resultsVisibility: getResultsVisibilityMode(poll),
        resultsVisibleAt: poll.votingSettings?.resultsVisibleAt || null,
        closesAt: poll.votingSettings?.closesAt || null,
      });
    }

    const [voteEvents, rawVotes, linkedArticles] = await Promise.all([
      VoteEvent.find({ pollId: poll._id }).sort({ createdAt: 1 }).lean(),
      Vote.find({ pollId: poll._id }).sort({ createdAt: 1 }).lean(),
      Article.find({ pollId: poll._id }).select('categoryId').lean(),
    ]);

    const directEventIds = [
      ...(Array.isArray(poll.eventIds) ? poll.eventIds : []),
      ...(poll.eventId ? [poll.eventId] : []),
    ].filter(Boolean);

    const linkedEventsQuery = [
      { pollIds: poll._id },
      { pollId: poll._id },
      ...(directEventIds.length > 0 ? [{ _id: { $in: directEventIds } }] : []),
    ];

    const linkedEvents = await Event.find({ $or: linkedEventsQuery })
      .select('_id categoryIds')
      .lean();

    const linkedEventIds = [
      ...new Set([
        ...directEventIds.map(String),
        ...linkedEvents.map((ev) => String(ev._id)),
      ]),
    ];

    const categoryIds = [
      ...new Set([
        ...linkedArticles.map((a) => a.categoryId).filter(Boolean).map(String),
        ...linkedEvents.flatMap((ev) => ev.categoryIds || []).filter(Boolean).map(String),
      ]),
    ];

    const markerOrClauses = [{ pollIds: poll._id }, { pollId: poll._id }];
    if (categoryIds.length > 0) {
      markerOrClauses.push(
        { categoryIds: { $in: categoryIds } },
        { categoryId: { $in: categoryIds } }
      );
    }
    if (linkedEventIds.length > 0) {
      markerOrClauses.push(
        { eventIds: { $in: linkedEventIds } },
        { eventId: { $in: linkedEventIds } }
      );
    }

    const matchedMarkers = await EventMarker.find({ $or: markerOrClauses })
      .populate('categoryIds', 'name slug')
      .populate('categoryId', 'name slug')
      .populate('eventIds', 'name customTitle slug')
      .populate('eventId', 'name customTitle slug')
      .sort({ markerDate: 1, createdAt: 1 })
      .lean();

    const toDateKey = (dt) => new Date(dt).toISOString().slice(0, 10);
    const pollIdStr = String(poll._id);
    const categoryIdSet = new Set(categoryIds);
    const linkedEventIdSet = new Set(linkedEventIds);

    const mergeUniqueRefs = (arrVal, singleVal) => {
      const list = [];
      const seen = new Set();
      for (const item of arrVal || []) {
        if (item && item._id && !seen.has(String(item._id))) {
          seen.add(String(item._id));
          list.push(item);
        }
      }
      if (singleVal && singleVal._id && !seen.has(String(singleVal._id))) {
        list.push(singleVal);
      }
      return list;
    };

    const eventMarkers = matchedMarkers.map((m) => {
      const markerPollIds = new Set([
        ...(Array.isArray(m.pollIds) ? m.pollIds.map(String) : []),
        ...(m.pollId ? [String(m.pollId)] : []),
      ]);
      const markerCats = mergeUniqueRefs(m.categoryIds, m.categoryId);
      const markerEvents = mergeUniqueRefs(m.eventIds, m.eventId);

      const assignments = [];
      if (markerPollIds.has(pollIdStr)) {
        assignments.push({ type: 'poll', label: 'Poll' });
      }
      for (const cat of markerCats) {
        if (categoryIdSet.has(String(cat._id))) {
          assignments.push({ type: 'category', label: `Category: ${cat.name}` });
        }
      }
      for (const ev of markerEvents) {
        if (linkedEventIdSet.has(String(ev._id))) {
          assignments.push({
            type: 'event',
            label: `Event: ${ev.customTitle || ev.name}`,
            url: ev.slug ? `/event/${ev.slug}` : null,
          });
        }
      }

      const primary = assignments[0] || { type: m.targetType || 'poll', label: 'Poll', url: null };
      const eventAssignment = assignments.find((a) => a.url);

      return {
        _id: String(m._id),
        title: m.title,
        description: m.description || '',
        markerDate: m.markerDate,
        dateKey: toDateKey(m.markerDate),
        color: m.color || 'red',
        targetType: primary.type,
        targetLabel: primary.label,
        url: eventAssignment?.url || null,
        assignments,
      };
    });

    const eventsByDate = new Map();
    for (const ev of eventMarkers) {
      if (!eventsByDate.has(ev.dateKey)) eventsByDate.set(ev.dateKey, []);
      eventsByDate.get(ev.dateKey).push(ev);
    }

    const chronologicalEvents =
      voteEvents.length > 0
        ? voteEvents.map((ve) => ({
            actorKey: String(ve.userId),
            optionId: String(ve.optionId),
            createdAt: ve.createdAt,
          }))
        : rawVotes.map((v) => ({
            actorKey: v.userId ? String(v.userId) : String(v.voterKey || v._id),
            optionId: String(v.optionId),
            createdAt: v.createdAt || poll.createdAt,
          }));

    const optionMap = new Map(
      (poll.options || []).map((o) => [String(o._id), { _id: String(o._id), text: o.text }])
    );

    const eventsGroupedByDay = new Map();
    for (const item of chronologicalEvents) {
      const k = toDateKey(item.createdAt);
      if (!eventsGroupedByDay.has(k)) eventsGroupedByDay.set(k, []);
      eventsGroupedByDay.get(k).push(item);
    }

    const allDateKeysSet = new Set(eventsGroupedByDay.keys());
    if (chronologicalEvents.length > 0) {
      const firstVoteKey = toDateKey(chronologicalEvents[0].createdAt);
      const lastVoteKey = toDateKey(chronologicalEvents[chronologicalEvents.length - 1].createdAt);
      for (const ev of eventMarkers) {
        if (ev.dateKey >= firstVoteKey && ev.dateKey <= lastVoteKey) {
          allDateKeysSet.add(ev.dateKey);
        }
      }
      const startDt = new Date(`${firstVoteKey}T00:00:00.000Z`);
      const endDt = new Date(`${lastVoteKey}T00:00:00.000Z`);
      const spanDays = Math.round((endDt - startDt) / (1000 * 60 * 60 * 24));
      if (spanDays > 0 && spanDays <= 45) {
        for (let i = 0; i <= spanDays; i += 1) {
          const d = new Date(startDt);
          d.setUTCDate(startDt.getUTCDate() + i);
          allDateKeysSet.add(d.toISOString().slice(0, 10));
        }
      }
    }

    const sortedDateKeys = [...allDateKeysSet].sort();

    const firstPickByActor = new Map();
    const currentActorOption = new Map();
    const runningCounts = new Map((poll.options || []).map((o) => [String(o._id), 0]));
    const switchPairCounts = new Map();
    const switchInCounts = new Map((poll.options || []).map((o) => [String(o._id), 0]));
    const switchOutCounts = new Map((poll.options || []).map((o) => [String(o._id), 0]));
    const switcherActors = new Set();

    let newVotersTotal = 0;
    let totalSwitches = 0;

    const timeline = sortedDateKeys.map((dateKey) => {
      const dayItems = eventsGroupedByDay.get(dateKey) || [];
      let newVoters = 0;
      const daySwitchActors = new Set();

      for (const ev of dayItems) {
        if (!optionMap.has(ev.optionId)) continue;

        if (!currentActorOption.has(ev.actorKey)) {
          firstPickByActor.set(ev.actorKey, ev.optionId);
          currentActorOption.set(ev.actorKey, ev.optionId);
          runningCounts.set(ev.optionId, (runningCounts.get(ev.optionId) || 0) + 1);
          newVoters += 1;
          newVotersTotal += 1;
        } else {
          const prevOptId = currentActorOption.get(ev.actorKey);
          if (prevOptId !== ev.optionId) {
            runningCounts.set(prevOptId, Math.max(0, (runningCounts.get(prevOptId) || 0) - 1));
            runningCounts.set(ev.optionId, (runningCounts.get(ev.optionId) || 0) + 1);
            currentActorOption.set(ev.actorKey, ev.optionId);

            const pairKey = `${prevOptId}__${ev.optionId}`;
            switchPairCounts.set(pairKey, (switchPairCounts.get(pairKey) || 0) + 1);
            switchOutCounts.set(prevOptId, (switchOutCounts.get(prevOptId) || 0) + 1);
            switchInCounts.set(ev.optionId, (switchInCounts.get(ev.optionId) || 0) + 1);

            switcherActors.add(ev.actorKey);
            daySwitchActors.add(ev.actorKey);
            totalSwitches += 1;
          }
        }
      }

      let dayTotal = 0;
      for (const c of runningCounts.values()) dayTotal += c;

      const shares = (poll.options || []).map((o) => {
        const oid = String(o._id);
        const count = runningCounts.get(oid) || 0;
        const pct = dayTotal > 0 ? Math.round((count / dayTotal) * 100) : 0;
        return {
          optionId: oid,
          text: o.text,
          votes: count,
          pct,
        };
      });

      return {
        date: dateKey,
        totalVotes: dayTotal,
        newVoters,
        switchers: daySwitchActors.size,
        shares,
        events: eventsByDate.get(dateKey) || [],
      };
    });

    const finalTotal = [...runningCounts.values()].reduce((s, c) => s + c, 0);
    const optionsSummary = (poll.options || []).map((o) => {
      const oid = String(o._id);
      const count = runningCounts.get(oid) || 0;
      const inCount = switchInCounts.get(oid) || 0;
      const outCount = switchOutCounts.get(oid) || 0;
      return {
        _id: oid,
        text: o.text,
        currentVotes: count,
        currentPct: finalTotal > 0 ? Math.round((count / finalTotal) * 100) : 0,
        switchIn: inCount,
        switchOut: outCount,
        netSwitch: inCount - outCount,
      };
    });

    const switchPairs = [...switchPairCounts.entries()]
      .map(([pairKey, count]) => {
        const [fromOptionId, toOptionId] = pairKey.split('__');
        return {
          fromOptionId,
          fromText: optionMap.get(fromOptionId)?.text || 'Removed option',
          toOptionId,
          toText: optionMap.get(toOptionId)?.text || 'Removed option',
          count,
        };
      })
      .sort((a, b) => b.count - a.count);

    // Determine if poll has a defined & revealed correct answer
    const answerMode = poll.correctAnswerConfig?.revealMode || 'none';
    const userActorKey = req.user ? `user_${req.user._id}` : null;
    const userActorAlt = req.user ? String(req.user._id) : null;
    const userFinalOptId =
      (userActorAlt && currentActorOption.get(userActorAlt)) ||
      (userActorKey && currentActorOption.get(userActorKey)) ||
      null;
    const hasUserVoted = Boolean(userFinalOptId);
    const isAnswerRevealed = computeAnswerRevealed(poll, hasUserVoted, isAdmin);

    let answerInsight = null;
    let answerPending = null;
    const definedCorrectId = poll.correctAnswerConfig?.correctOptionId
      ? String(poll.correctAnswerConfig.correctOptionId)
      : null;

    if (answerMode !== 'none' && definedCorrectId && optionMap.has(definedCorrectId)) {
      if (isAnswerRevealed) {
        const correctVotes = runningCounts.get(definedCorrectId) || 0;
        const correctPct = finalTotal > 0 ? Math.round((correctVotes / finalTotal) * 100) : 0;
        let firstPickCorrectCount = 0;
        for (const optId of firstPickByActor.values()) {
          if (optId === definedCorrectId) firstPickCorrectCount += 1;
        }
        const firstPickTotal = firstPickByActor.size;
        const firstPickCorrectPct =
          firstPickTotal > 0 ? Math.round((firstPickCorrectCount / firstPickTotal) * 100) : 0;
        const switchedToCorrect = switchInCounts.get(definedCorrectId) || 0;
        const switchedAwayFromCorrect = switchOutCounts.get(definedCorrectId) || 0;

        answerInsight = {
          correctOptionId: definedCorrectId,
          correctOptionText: optionMap.get(definedCorrectId)?.text || '',
          correctVotes,
          incorrectVotes: Math.max(0, finalTotal - correctVotes),
          totalVoters: finalTotal,
          correctPct,
          firstPickCorrectCount,
          firstPickCorrectPct,
          accuracyMomentumPct: correctPct - firstPickCorrectPct,
          switchedToCorrect,
          switchedAwayFromCorrect,
          netSwitchToCorrect: switchedToCorrect - switchedAwayFromCorrect,
          userPickedCorrect: userFinalOptId ? userFinalOptId === definedCorrectId : null,
          userPickedOptionText: userFinalOptId
            ? optionMap.get(userFinalOptId)?.text || null
            : null,
        };
      } else {
        answerPending = {
          revealMode: answerMode,
          revealAt: poll.correctAnswerConfig?.revealAt || null,
        };
      }
    }

    // Audience Demographics & "Good to Know" Facts
    const voterUserIds = [
      ...new Set(rawVotes.map((v) => v.userId).filter(Boolean).map(String)),
    ];
    const voterUsers =
      voterUserIds.length > 0
        ? await User.find({ _id: { $in: voterUserIds } })
            .select('location ageGroup gender')
            .lean()
        : [];
    const userMap = new Map(voterUsers.map((u) => [String(u._id), u]));

    const demographicRecords = rawVotes
      .filter((v) => optionMap.has(String(v.optionId)))
      .map((v) => {
        const u = v.userId ? userMap.get(String(v.userId)) : null;
        return {
          optionId: String(v.optionId),
          location: v.location || u?.location || '',
          ageGroup: u?.ageGroup || '',
          gender: u?.gender || '',
        };
      });

    const locationsAgg = aggregateDemographicDimension(
      demographicRecords,
      (r) => r.location,
      poll.options || []
    );
    const ageAgg = aggregateDemographicDimension(
      demographicRecords,
      (r) => r.ageGroup,
      poll.options || [],
      ['18-24', '25-34', '35-44', '45+']
    );
    const genderAgg = aggregateDemographicDimension(
      demographicRecords,
      (r) => r.gender,
      poll.options || [],
      ['Female', 'Male', 'Other']
    );

    const crowdSummaryPayload = {
      totalUniqueVoters: currentActorOption.size,
      newVotersTotal,
      switchersTotal: switcherActors.size,
      totalSwitchActions: totalSwitches,
    };

    const facts = buildPollFacts({
      optionsSummary,
      finalTotal,
      timeline,
      crowdSummary: crowdSummaryPayload,
      switchPairs,
      locations: locationsAgg,
      ageGroups: ageAgg,
      genders: genderAgg,
    });

    res.json({
      hidden: false,
      question: poll.question,
      options: optionsSummary,
      timeline,
      switchFlow: {
        totalSwitches,
        uniqueSwitchers: switcherActors.size,
        pairs: switchPairs,
      },
      crowdSummary: crowdSummaryPayload,
      eventMarkers,
      answerInsight,
      answerPending,
      audienceInsights: {
        totalVotes: rawVotes.length,
        locations: {
          knownCount: locationsAgg.knownTotal,
          totalRegions: locationsAgg.rows.length,
          items: locationsAgg.rows.slice(0, 8),
        },
        ageGroups: {
          knownCount: ageAgg.knownTotal,
          items: ageAgg.rows,
        },
        genders: {
          knownCount: genderAgg.knownTotal,
          items: genderAgg.rows,
        },
        facts,
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/polls/:id - Get single poll with linked articles & option vote breakdown
router.get('/:id', optionalAuth, optionalAdminAuth, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    const poll = await Poll.findById(req.params.id)
      .populate('eventIds', 'name slug eventDate categoryIds')
      .populate('eventId', 'name slug eventDate categoryIds')
      .lean();
    if (!poll) {
      return res.status(404).json({ error: 'Poll not found' });
    }

    const isAdmin = req.query.admin === 'true' && Boolean(req.admin);
    const voterKey = req.query.voterKey ? String(req.query.voterKey) : null;
    const response = await buildSinglePollResponse(poll, {
      isAdmin,
      user: req.user || null,
      voterKey,
    });

    if (!isAdmin && req.query.noTrack !== 'true') {
      const catId =
        response.linkedArticles?.[0]?.categoryId ||
        response.linkedEvents?.[0]?.categoryIds?.[0] ||
        null;
      Poll.updateOne({ _id: poll._id }, { $inc: { views: 1 } }).catch(() => {});
      recordViewEvent({
        entityType: 'poll',
        entityId: poll._id,
        categoryId: catId,
        user: req.user || null,
      });
    }

    res.json(response);
  } catch (err) {
    next(err);
  }
});

// POST /api/polls/:id/vote - Submit or change a vote (requires verified user; appends immutable VoteEvent)
router.post('/:id/vote', requireAuth, async (req, res, next) => {
  try {
    const poll = await Poll.findById(req.params.id)
      .populate('eventIds', 'name slug eventDate categoryIds')
      .populate('eventId', 'name slug eventDate categoryIds')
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
    const existing = await Vote.findOne({
      pollId: poll._id,
      $or: [{ voterKey }, { userId: req.user._id }],
    });
    if (existing) {
      if (!poll.votingSettings?.allowEditVote) {
        return res.status(409).json({ error: 'You have already voted on this poll' });
      }
      existing.optionId = matchedOption._id;
      existing.userId = req.user._id;
      existing.voterKey = voterKey;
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
    invalidatePublicCache('articles:');
    invalidatePublicCache('site-config:');
    res.json(response);
  } catch (err) {
    next(err);
  }
});

// POST /api/polls - Create poll
router.post('/', requireAdmin, async (req, res, next) => {
  try {
    const payload = buildPollPayload(req.body);
    const validationError = validatePollPayload(payload);
    if (validationError) {
      return res.status(400).json({ error: validationError });
    }

    const poll = await Poll.create(payload);
    await syncPollEvents(poll._id, payload.eventIds);

    const rawMarkers = Array.isArray(req.body.eventMarkers) ? req.body.eventMarkers : [];
    const VALID_COLORS = new Set(['red', 'blue', 'green']);
    const markerDocs = rawMarkers
      .filter((m) => m && m.title && String(m.title).trim() && m.markerDate)
      .map((m) => {
        const dt = new Date(m.markerDate);
        if (Number.isNaN(dt.getTime())) return null;
        return {
          title: String(m.title).trim().slice(0, 160),
          description: String(m.description || '').trim().slice(0, 1000),
          markerDate: dt,
          color: VALID_COLORS.has(m.color) ? m.color : 'red',
          pollIds: [poll._id],
          pollId: poll._id,
          categoryIds: [],
          eventIds: [],
          targetType: 'poll',
        };
      })
      .filter(Boolean);

    if (markerDocs.length > 0) {
      await EventMarker.insertMany(markerDocs);
    }

    const linkedEvents =
      payload.eventIds.length > 0
        ? await Event.find({ _id: { $in: payload.eventIds } })
            .select('_id name slug eventDate categoryIds')
            .lean()
        : [];
    res.status(201).json({
      ...poll.toObject(),
      linkedArticles: [],
      totalVotes: 0,
      linkedEvents,
      linkedEvent: linkedEvents[0] || null,
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/polls/:id - Update poll
router.put('/:id', requireAdmin, async (req, res, next) => {
  try {
    const existing = await Poll.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Poll not found' });
    }

    const payload = buildPollPayload(req.body, existing.options || []);
    const validationError = validatePollPayload(payload);
    if (validationError) {
      return res.status(400).json({ error: validationError });
    }

    existing.question = payload.question;
    existing.options = payload.options;
    existing.status = payload.status;
    existing.votingSettings = payload.votingSettings;
    existing.correctAnswerConfig = payload.correctAnswerConfig;
    existing.eventIds = payload.eventIds;
    existing.eventId = payload.eventId || null;

    await existing.save();
    await syncPollEvents(existing._id, payload.eventIds);

    const [linkedArticles, linkedEvents] = await Promise.all([
      Article.find({ pollId: existing._id }).select('_id title status').lean(),
      existing.eventIds?.length > 0
        ? Event.find({ _id: { $in: existing.eventIds } })
            .select('_id name slug eventDate categoryIds')
            .lean()
        : Promise.resolve([]),
    ]);
    const totalVotes = await Vote.countDocuments({ pollId: existing._id });

    invalidatePublicCache('articles:');
    invalidatePublicCache('site-config:');
    invalidatePublicCache('events:');
    res.json({
      ...existing.toObject(),
      linkedArticles,
      totalVotes,
      linkedEvents,
      linkedEvent: linkedEvents[0] || null,
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/polls/:id - Delete poll & unlink from articles
router.delete('/:id', requireAdmin, async (req, res, next) => {
  try {
    const poll = await Poll.findById(req.params.id);
    if (!poll) {
      return res.status(404).json({ error: 'Poll not found' });
    }

    await Promise.all([
      Article.updateMany({ pollId: poll._id }, { $set: { pollId: null } }),
      Event.updateMany({ pollIds: poll._id }, { $pull: { pollIds: poll._id } }),
      Event.updateMany({ pollId: poll._id }, { $set: { pollId: null } }),
      Vote.deleteMany({ pollId: poll._id }),
      poll.deleteOne(),
    ]);

    invalidatePublicCache('articles:');
    invalidatePublicCache('site-config:');
    invalidatePublicCache('events:');
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

export default router;

