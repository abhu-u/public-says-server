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

// GET /api/events - List events with optional search, categoryId, pollId, hasPolls & pagination
router.get('/', async (req, res, next) => {
  try {
    const { search, categoryId, pollId, hasPolls, sort } = req.query;
    const conditions = [];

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

    if (search && search.trim()) {
      const regex = new RegExp(search.trim(), 'i');
      conditions.push({ $or: [{ name: regex }, { description: regex }] });
    }

    const filter = conditions.length > 0 ? { $and: conditions } : {};
    const pagination = parsePagination(req.query);
    const total = await Event.countDocuments(filter);

    const sortObj =
      sort === 'latest' ? { createdAt: -1, eventDate: -1 } : { eventDate: 1, createdAt: -1 };

    let query = Event.find(filter)
      .populate('categoryIds', 'name slug')
      .populate('pollIds', 'question status')
      .populate('pollId', 'question status')
      .sort(sortObj);

    if (pagination) {
      query = query.skip(pagination.skip).limit(pagination.limit);
    }

    const events = await query.lean();
    const normalized = events.map((ev) => ({
      ...ev,
      polls: normalizeEventPolls(ev),
    }));

    if (pagination) {
      return res.json(paginatedResponse(normalized, total, pagination));
    }
    res.json(normalized);
  } catch (err) {
    next(err);
  }
});

// GET /api/events/by-slug/:slug - User-facing Event Details Page with full poll cards & categories
router.get('/by-slug/:slug', optionalAuth, async (req, res, next) => {
  try {
    const ev = await Event.findOne({ slug: req.params.slug })
      .populate('categoryIds', 'name slug')
      .populate('pollIds', 'question status options votingSettings correctAnswerConfig')
      .populate('pollId', 'question status options votingSettings correctAnswerConfig')
      .lean();

    if (!ev) {
      return res.status(404).json({ error: 'Event not found' });
    }

    const polls = normalizeEventPolls(ev);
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
        ? Vote.find({ pollId: { $in: pollIds }, voterKey: `user_${req.user._id}` }).lean()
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

      const minVotes = p.votingSettings?.minVotesToShowCharts;
      const chartsVisible = !minVotes || minVotes <= 0 || totalVotes >= minVotes;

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
        totalVotes: chartsVisible ? totalVotes : null,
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
router.post('/', async (req, res, next) => {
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
router.put('/:id', async (req, res, next) => {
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

    res.json({ ...populated, polls: normalizeEventPolls(populated) });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/events/:id - Delete event
router.delete('/:id', async (req, res, next) => {
  try {
    const event = await Event.findByIdAndDelete(req.params.id);
    if (!event) {
      return res.status(404).json({ error: 'Event not found' });
    }
    await Poll.updateMany({ eventId: event._id }, { $set: { eventId: null } });
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

export default router;
