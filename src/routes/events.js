import express from 'express';
import mongoose from 'mongoose';
import Event from '../models/Event.js';
import Category from '../models/Category.js';
import Poll from '../models/Poll.js';
import Article from '../models/Article.js';
import Vote from '../models/Vote.js';
import { generateUniqueSlug } from '../utils/slugify.js';
import { parsePagination, paginatedResponse } from '../utils/paginate.js';
import { optionalAuth } from '../utils/auth.js';
import { requireAdmin } from '../utils/adminAuth.js';
import { computeChartsVisible, computeResultsVisible } from '../utils/pollVisibility.js';
import { recordViewEvent } from '../utils/trackView.js';
import {
  buildCacheKey,
  getCachedResponse,
  invalidatePublicCache,
  setCachedResponse,
} from '../utils/responseCache.js';

const router = express.Router();

function extractObjectIds(arrVal, singleVal) {
  if (Array.isArray(arrVal)) {
    return [...new Set(arrVal.filter(Boolean).map(String))];
  }
  if (singleVal !== undefined) {
    return singleVal ? [String(singleVal)] : [];
  }
  return undefined;
}

async function validateIds(Model, ids) {
  if (!ids || ids.length === 0) return true;
  if (ids.some((id) => !mongoose.isValidObjectId(id))) return false;
  const count = await Model.countDocuments({ _id: { $in: ids } });
  return count === ids.length;
}

function normalizeEventPolls(ev) {
  const list = [];
  const seen = new Set();
  for (const p of ev.pollIds || []) {
    if (p && p._id && !seen.has(String(p._id))) {
      seen.add(String(p._id));
      list.push(p);
    }
  }
  if (ev.pollId && ev.pollId._id && !seen.has(String(ev.pollId._id))) {
    list.push(ev.pollId);
  }
  return list;
}

// GET /api/events - List events with optional search, categoryId, pollId, hasPolls, upcoming & pagination
router.get('/', async (req, res, next) => {
  try {
    const canCache = !req.headers['x-admin-authorization'];
    const cacheKey = canCache ? buildCacheKey('events:', req.query) : null;
    if (cacheKey) {
      const hit = getCachedResponse(cacheKey);
      if (hit) {
        res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
        return res.json(hit);
      }
    }
    res.set('Cache-Control', canCache ? 'public, max-age=30, stale-while-revalidate=60' : 'no-store');
    const { search, categoryId, pollId, hasPolls, upcoming, sort } = req.query;
    const conditions = [];
    const now = new Date();

    if (categoryId === 'none') {
      conditions.push({
        $or: [{ categoryIds: { $size: 0 } }, { categoryIds: { $exists: false } }],
      });
    } else if (categoryId) {
      conditions.push({ categoryIds: categoryId });
    }

    if (pollId) {
      conditions.push({ $or: [{ pollIds: pollId }, { pollId }] });
    }

    if (hasPolls === 'true') {
      conditions.push({
        $or: [{ 'pollIds.0': { $exists: true } }, { pollId: { $ne: null } }],
      });
    }

    if (upcoming === 'true' || upcoming === 'false') {
      const startOfToday = new Date(now);
      startOfToday.setHours(0, 0, 0, 0);
      const upcomingClauses = [
        { endDate: { $gte: now } },
        { eventDate: { $gte: now } },
        { endDate: null, hasTime: false, eventDate: { $gte: startOfToday } },
      ];
      if (upcoming === 'true') {
        conditions.push({ $or: upcomingClauses });
      } else {
        conditions.push({ $nor: upcomingClauses });
      }
    }

    if (search && search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      const matchingPolls = await Poll.find({ question: regex })
        .select('_id eventIds eventId')
        .lean();
      const pollIdsMatched = [];
      const eventIdsMatched = [];
      for (const p of matchingPolls) {
        pollIdsMatched.push(p._id);
        if (Array.isArray(p.eventIds)) eventIdsMatched.push(...p.eventIds);
        if (p.eventId) eventIdsMatched.push(p.eventId);
      }
      const orClauses = [{ name: regex }, { customTitle: regex }, { description: regex }];
      if (pollIdsMatched.length > 0) {
        orClauses.push(
          { pollIds: { $in: pollIdsMatched } },
          { pollId: { $in: pollIdsMatched } }
        );
      }
      if (eventIdsMatched.length > 0) {
        orClauses.push({ _id: { $in: eventIdsMatched } });
      }
      conditions.push({ $or: orClauses });
    }

    const filter = conditions.length > 0 ? { $and: conditions } : {};
    const pagination = parsePagination(req.query);
    const total = await Event.countDocuments(filter);

    let events;
    if (sort === 'upcoming' && upcoming !== 'true' && upcoming !== 'false') {
      const rawAll = await Event.find(filter).select('_id eventDate endDate').lean();
      const nowMs = now.getTime();
      const upcomingItems = [];
      const pastItems = [];
      for (const item of rawAll) {
        const effectiveEnd = new Date(item.endDate || item.eventDate).getTime();
        if (effectiveEnd >= nowMs) upcomingItems.push(item);
        else pastItems.push(item);
      }
      upcomingItems.sort((a, b) => new Date(a.eventDate) - new Date(b.eventDate));
      pastItems.sort((a, b) => new Date(b.eventDate) - new Date(a.eventDate));
      const combined = [...upcomingItems, ...pastItems];
      const pageSlice = pagination
        ? combined.slice(pagination.skip, pagination.skip + pagination.limit)
        : combined;
      const pageIds = pageSlice.map((e) => e._id);
      const fetched =
        pageIds.length > 0
          ? await Event.find({ _id: { $in: pageIds } })
            .populate('categoryIds', 'name slug')
            .populate('pollIds', 'question status')
            .populate('pollId', 'question status')
            .lean()
          : [];
      const byId = new Map(fetched.map((e) => [String(e._id), e]));
      events = pageIds.map((id) => byId.get(String(id))).filter(Boolean);
    } else {
      const sortObj =
        sort === 'latest' || upcoming === 'false'
          ? { eventDate: -1, createdAt: -1 }
          : { eventDate: 1, createdAt: -1 };

      let query = Event.find(filter)
        .populate('categoryIds', 'name slug')
        .populate('pollIds', 'question status')
        .populate('pollId', 'question status')
        .sort(sortObj);

      if (pagination) {
        query = query.skip(pagination.skip).limit(pagination.limit);
      }

      events = await query.lean();
    }
    const evIds = events.map((e) => e._id);
    const reversePolls =
      evIds.length > 0
        ? await Poll.find({ $or: [{ eventIds: { $in: evIds } }, { eventId: { $in: evIds } }] })
          .select('_id question status eventIds eventId')
          .lean()
        : [];

    const pollsByEv = new Map();
    for (const p of reversePolls) {
      const refs = [
        ...(Array.isArray(p.eventIds) ? p.eventIds : []),
        ...(p.eventId ? [p.eventId] : []),
      ];
      for (const refId of refs) {
        const key = String(refId);
        if (!pollsByEv.has(key)) pollsByEv.set(key, []);
        pollsByEv.get(key).push({ _id: p._id, question: p.question, status: p.status });
      }
    }

    const normalized = events.map((ev) => {
      const direct = normalizeEventPolls(ev);
      const fromPolls = pollsByEv.get(String(ev._id)) || [];
      const seen = new Set(direct.map((p) => String(p._id)));
      const merged = [...direct];
      for (const p of fromPolls) {
        if (!seen.has(String(p._id))) {
          seen.add(String(p._id));
          merged.push(p);
        }
      }
      return {
        ...ev,
        polls: merged,
      };
    });

    const payload = pagination ? paginatedResponse(normalized, total, pagination) : normalized;
    if (cacheKey) {
      setCachedResponse(cacheKey, payload, 60_000);
    }
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

// GET /api/events/by-slug/:slug - User-facing Event Details Page with full poll cards & categories
router.get('/by-slug/:slug', optionalAuth, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    const ev = await Event.findOne({ slug: req.params.slug })
      .populate('categoryIds', 'name slug')
      .populate('pollIds', 'question status options votingSettings correctAnswerConfig')
      .populate('pollId', 'question status options votingSettings correctAnswerConfig')
      .lean();

    if (!ev) {
      return res.status(404).json({ error: 'Event not found' });
    }

    if (req.query.noTrack !== 'true') {
      const primaryCatId = ev.categoryIds?.[0]?._id || ev.categoryIds?.[0] || null;
      Event.updateOne({ _id: ev._id }, { $inc: { views: 1 } }).catch(() => {});
      recordViewEvent({
        entityType: 'event',
        entityId: ev._id,
        categoryId: primaryCatId,
        user: req.user || null,
      });
    }

    const [directPolls, reversePolls] = await Promise.all([
      Promise.resolve(normalizeEventPolls(ev)),
      Poll.find({ $or: [{ eventIds: ev._id }, { eventId: ev._id }] })
        .select('question status options votingSettings correctAnswerConfig')
        .lean(),
    ]);
    const seenPollIds = new Set(directPolls.map((p) => String(p._id)));
    const polls = [...directPolls];
    for (const rp of reversePolls) {
      if (!seenPollIds.has(String(rp._id))) {
        seenPollIds.add(String(rp._id));
        polls.push(rp);
      }
    }
    const pollIds = polls.map((p) => p._id);

    const [linkedArticles, voteAgg, userVotes] = await Promise.all([
      pollIds.length > 0
        ? Article.find({ pollId: { $in: pollIds } })
          .populate('categoryId', 'name slug')
          .select('_id title slug pollId categoryId')
          .lean()
        : Promise.resolve([]),
      pollIds.length > 0
        ? Vote.aggregate([
          { $match: { pollId: { $in: pollIds } } },
          { $group: { _id: { pollId: '$pollId', optionId: '$optionId' }, count: { $sum: 1 } } },
        ])
        : Promise.resolve([]),
      req.user && pollIds.length > 0
        ? Vote.find({
            pollId: { $in: pollIds },
            $or: [{ userId: req.user._id }, { voterKey: `user_${req.user._id}` }],
          }).lean()
        : Promise.resolve([]),
    ]);

    const articleByPoll = new Map();
    const articlesByPoll = new Map();
    for (const art of linkedArticles) {
      const key = String(art.pollId);
      if (!articleByPoll.has(key)) articleByPoll.set(key, art);
      if (!articlesByPoll.has(key)) articlesByPoll.set(key, []);
      articlesByPoll.get(key).push({
        _id: art._id,
        title: art.title,
        slug: art.slug,
        categoryId: art.categoryId || null,
      });
    }

    const voteCountsByPoll = new Map();
    for (const row of voteAgg) {
      const pid = String(row._id.pollId);
      if (!voteCountsByPoll.has(pid)) voteCountsByPoll.set(pid, new Map());
      voteCountsByPoll.get(pid).set(String(row._id.optionId), row.count);
    }

    const userVoteMap = new Map(userVotes.map((v) => [String(v.pollId), String(v.optionId)]));

    const enrichedPolls = polls.map((p) => {
      const pid = String(p._id);
      const optMap = voteCountsByPoll.get(pid) || new Map();
      let totalVotes = 0;
      for (const c of optMap.values()) totalVotes += c;

      const resultsVisible = computeResultsVisible(p, false);
      const chartsVisible = computeChartsVisible(p, totalVotes, false);
      const revealMode = p.correctAnswerConfig?.revealMode || 'none';
      const isPredictionPoll =
        revealMode !== 'none' || Boolean(p.correctAnswerConfig?.correctOptionId);

      const options = (p.options || []).map((opt) => {
        const count = optMap.get(String(opt._id)) || 0;
        return chartsVisible
          ? {
            ...opt,
            votes: count,
            percentage: totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0,
          }
          : opt;
      });

      const linkedArticle = articleByPoll.get(pid) || null;
      const pollLinkedArticles = articlesByPoll.get(pid) || [];
      const category = linkedArticle?.categoryId || ev.categoryIds?.[0] || null;

      return {
        ...p,
        options,
        isPredictionPoll,
        totalVotes: chartsVisible ? totalVotes : null,
        resultsVisible,
        resultsHidden: !resultsVisible,
        chartsVisible,
        chartsHidden: !chartsVisible,
        userVoteOptionId: userVoteMap.get(pid) || null,
        linkedArticle: linkedArticle
          ? { _id: linkedArticle._id, title: linkedArticle.title, slug: linkedArticle.slug }
          : null,
        linkedArticles: pollLinkedArticles,
        category,
      };
    });

    res.json({
      ...ev,
      polls: enrichedPolls,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/events - Create event
router.post('/', requireAdmin, async (req, res, next) => {
  try {
    const {
      name,
      customTitle = '',
      heroImage = '',
      description = '',
      eventDate,
      endDate = null,
      hasTime = true,
    } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Event name is required' });
    }
    if (!eventDate) {
      return res.status(400).json({ error: 'Event start date is required' });
    }

    const categoryIds = extractObjectIds(req.body.categoryIds, req.body.categoryId) ?? [];
    if (!(await validateIds(Category, categoryIds))) {
      return res.status(400).json({ error: 'One or more selected categories do not exist' });
    }

    const pollIds = extractObjectIds(req.body.pollIds, req.body.pollId) ?? [];
    if (!(await validateIds(Poll, pollIds))) {
      return res.status(400).json({ error: 'One or more selected polls do not exist' });
    }

    const slug = await generateUniqueSlug(Event, name);
    const event = await Event.create({
      name: name.trim(),
      customTitle: String(customTitle || '').trim(),
      heroImage: String(heroImage || '').trim(),
      slug,
      description: String(description).trim(),
      eventDate: new Date(eventDate),
      endDate: endDate ? new Date(endDate) : null,
      hasTime: Boolean(hasTime),
      categoryIds,
      pollIds,
      pollId: pollIds[0] || null,
    });

    const populated = await Event.findById(event._id)
      .populate('categoryIds', 'name slug')
      .populate('pollIds', 'question status')
      .populate('pollId', 'question status')
      .lean();

    res.status(201).json({ ...populated, polls: normalizeEventPolls(populated) });
  } catch (err) {
    next(err);
  }
});

// PUT /api/events/:id - Update event
router.put('/:id', requireAdmin, async (req, res, next) => {
  try {
    const event = await Event.findById(req.params.id);
    if (!event) {
      return res.status(404).json({ error: 'Event not found' });
    }

    const { name, customTitle, heroImage, description, eventDate, endDate, hasTime } = req.body;

    if (name !== undefined) {
      if (!name.trim()) {
        return res.status(400).json({ error: 'Event name cannot be empty' });
      }
      if (name.trim() !== event.name) {
        event.slug = await generateUniqueSlug(Event, name, event._id);
      }
      event.name = name.trim();
    }
    if (customTitle !== undefined) event.customTitle = String(customTitle || '').trim();
    if (heroImage !== undefined) event.heroImage = String(heroImage || '').trim();
    if (description !== undefined) event.description = String(description).trim();
    if (eventDate !== undefined) {
      if (!eventDate) {
        return res.status(400).json({ error: 'Event start date is required' });
      }
      event.eventDate = new Date(eventDate);
    }
    if (endDate !== undefined) {
      event.endDate = endDate ? new Date(endDate) : null;
    }
    if (hasTime !== undefined) {
      event.hasTime = Boolean(hasTime);
    }

    const categoryIds = extractObjectIds(req.body.categoryIds, req.body.categoryId);
    if (categoryIds !== undefined) {
      if (!(await validateIds(Category, categoryIds))) {
        return res.status(400).json({ error: 'One or more selected categories do not exist' });
      }
      event.categoryIds = categoryIds;
    }

    const pollIds = extractObjectIds(req.body.pollIds, req.body.pollId);
    if (pollIds !== undefined) {
      if (!(await validateIds(Poll, pollIds))) {
        return res.status(400).json({ error: 'One or more selected polls do not exist' });
      }
      event.pollIds = pollIds;
      event.pollId = pollIds[0] || null;
    }

    await event.save();
    const populated = await Event.findById(event._id)
      .populate('categoryIds', 'name slug')
      .populate('pollIds', 'question status')
      .populate('pollId', 'question status')
      .lean();

    invalidatePublicCache('events:');
    invalidatePublicCache('site-config:');
    res.json({ ...populated, polls: normalizeEventPolls(populated) });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/events/:id - Delete event
router.delete('/:id', requireAdmin, async (req, res, next) => {
  try {
    const event = await Event.findByIdAndDelete(req.params.id);
    if (!event) {
      return res.status(404).json({ error: 'Event not found' });
    }
    await Poll.updateMany({ eventId: event._id }, { $set: { eventId: null } });
    invalidatePublicCache('events:');
    invalidatePublicCache('site-config:');
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

export default router;
