import express from 'express';
import mongoose from 'mongoose';
import EventMarker from '../models/EventMarker.js';
import Poll from '../models/Poll.js';
import Category from '../models/Category.js';
import Event from '../models/Event.js';
import { requireAdmin } from '../utils/adminAuth.js';

const router = express.Router();

const TARGET_TYPES = new Set(['poll', 'category', 'event']);
const MARKER_COLORS = new Set(['red', 'blue', 'green']);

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

function mergeUniqueDocs(arrVal, singleVal) {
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
}

function normalizeMarker(marker) {
  const polls = mergeUniqueDocs(marker.pollIds, marker.pollId);
  const categories = mergeUniqueDocs(marker.categoryIds, marker.categoryId);
  const events = mergeUniqueDocs(marker.eventIds, marker.eventId);
  return {
    ...marker,
    polls,
    categories,
    events,
  };
}

function deriveTargetType(pollIds, categoryIds, eventIds) {
  const activeCount =
    (pollIds.length > 0 ? 1 : 0) +
    (categoryIds.length > 0 ? 1 : 0) +
    (eventIds.length > 0 ? 1 : 0);
  if (activeCount > 1) return 'multi';
  if (pollIds.length > 0) return 'poll';
  if (categoryIds.length > 0) return 'category';
  if (eventIds.length > 0) return 'event';
  return 'multi';
}

function populateMarkerQuery(query) {
  return query
    .populate('pollIds', 'question status')
    .populate('pollId', 'question status')
    .populate('categoryIds', 'name slug')
    .populate('categoryId', 'name slug')
    .populate('eventIds', 'name customTitle slug eventDate')
    .populate('eventId', 'name customTitle slug eventDate');
}

// GET /api/event-markers - List event markers with optional search & assignment filters
router.get('/', async (req, res, next) => {
  try {
    const { search, targetType, pollId, categoryId, eventId } = req.query;
    const conditions = [];

    if (targetType === 'poll') {
      conditions.push({ $or: [{ 'pollIds.0': { $exists: true } }, { pollId: { $ne: null } }] });
    } else if (targetType === 'category') {
      conditions.push({
        $or: [{ 'categoryIds.0': { $exists: true } }, { categoryId: { $ne: null } }],
      });
    } else if (targetType === 'event') {
      conditions.push({ $or: [{ 'eventIds.0': { $exists: true } }, { eventId: { $ne: null } }] });
    }

    if (pollId && mongoose.isValidObjectId(pollId)) {
      conditions.push({ $or: [{ pollIds: pollId }, { pollId }] });
    }
    if (categoryId && mongoose.isValidObjectId(categoryId)) {
      conditions.push({ $or: [{ categoryIds: categoryId }, { categoryId }] });
    }
    if (eventId && mongoose.isValidObjectId(eventId)) {
      conditions.push({ $or: [{ eventIds: eventId }, { eventId }] });
    }
    if (search && search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      conditions.push({ $or: [{ title: regex }, { description: regex }] });
    }

    const filter = conditions.length > 0 ? { $and: conditions } : {};
    const markers = await populateMarkerQuery(
      EventMarker.find(filter).sort({ markerDate: -1, createdAt: -1 })
    ).lean();

    res.json(markers.map(normalizeMarker));
  } catch (err) {
    next(err);
  }
});

// POST /api/event-markers - Create event marker
router.post('/', requireAdmin, async (req, res, next) => {
  try {
    const { title, description = '', markerDate, color = 'red', targetType } = req.body;

    if (!title || !String(title).trim()) {
      return res.status(400).json({ error: 'Marker title is required' });
    }
    if (!markerDate) {
      return res.status(400).json({ error: 'Marker date & time is required' });
    }
    const parsedDate = new Date(markerDate);
    if (Number.isNaN(parsedDate.getTime())) {
      return res.status(400).json({ error: 'Invalid marker date & time' });
    }
    if (color !== undefined && !MARKER_COLORS.has(color)) {
      return res.status(400).json({ error: 'Marker color must be red, blue, or green' });
    }

    let pollIds = extractObjectIds(req.body.pollIds, req.body.pollId) ?? [];
    let categoryIds = extractObjectIds(req.body.categoryIds, req.body.categoryId) ?? [];
    let eventIds = extractObjectIds(req.body.eventIds, req.body.eventId) ?? [];

    // Support legacy targetType-scoped payloads when explicit arrays aren't passed
    if (targetType && TARGET_TYPES.has(targetType) && !Array.isArray(req.body.pollIds) && !Array.isArray(req.body.categoryIds) && !Array.isArray(req.body.eventIds)) {
      if (targetType === 'poll') {
        categoryIds = [];
        eventIds = [];
      } else if (targetType === 'category') {
        pollIds = [];
        eventIds = [];
      } else if (targetType === 'event') {
        pollIds = [];
        categoryIds = [];
      }
    }

    if (pollIds.length + categoryIds.length + eventIds.length === 0) {
      return res
        .status(400)
        .json({ error: 'Please assign the marker to at least one poll, category, or event' });
    }

    if (!(await validateIds(Poll, pollIds))) {
      return res.status(400).json({ error: 'One or more selected polls do not exist' });
    }
    if (!(await validateIds(Category, categoryIds))) {
      return res.status(400).json({ error: 'One or more selected categories do not exist' });
    }
    if (!(await validateIds(Event, eventIds))) {
      return res.status(400).json({ error: 'One or more selected events do not exist' });
    }

    const created = await EventMarker.create({
      title: String(title).trim(),
      description: String(description || '').trim(),
      markerDate: parsedDate,
      color: MARKER_COLORS.has(color) ? color : 'red',
      pollIds,
      categoryIds,
      eventIds,
      pollId: pollIds[0] || null,
      categoryId: categoryIds[0] || null,
      eventId: eventIds[0] || null,
      targetType: deriveTargetType(pollIds, categoryIds, eventIds),
    });

    const populated = await populateMarkerQuery(EventMarker.findById(created._id)).lean();
    res.status(201).json(normalizeMarker(populated));
  } catch (err) {
    next(err);
  }
});

// PUT /api/event-markers/:id - Update event marker
router.put('/:id', requireAdmin, async (req, res, next) => {
  try {
    const marker = await EventMarker.findById(req.params.id);
    if (!marker) {
      return res.status(404).json({ error: 'Event marker not found' });
    }

    const { title, description, markerDate, color } = req.body;

    if (title !== undefined) {
      if (!String(title).trim()) {
        return res.status(400).json({ error: 'Marker title cannot be empty' });
      }
      marker.title = String(title).trim();
    }

    if (description !== undefined) {
      marker.description = String(description || '').trim();
    }

    if (markerDate !== undefined) {
      if (!markerDate) {
        return res.status(400).json({ error: 'Marker date & time is required' });
      }
      const parsedDate = new Date(markerDate);
      if (Number.isNaN(parsedDate.getTime())) {
        return res.status(400).json({ error: 'Invalid marker date & time' });
      }
      marker.markerDate = parsedDate;
    }

    if (color !== undefined) {
      if (!MARKER_COLORS.has(color)) {
        return res.status(400).json({ error: 'Marker color must be red, blue, or green' });
      }
      marker.color = color;
    }

    const existingPollIds = [
      ...new Set([
        ...(Array.isArray(marker.pollIds) ? marker.pollIds.map(String) : []),
        ...(marker.pollId ? [String(marker.pollId)] : []),
      ]),
    ];
    const existingCategoryIds = [
      ...new Set([
        ...(Array.isArray(marker.categoryIds) ? marker.categoryIds.map(String) : []),
        ...(marker.categoryId ? [String(marker.categoryId)] : []),
      ]),
    ];
    const existingEventIds = [
      ...new Set([
        ...(Array.isArray(marker.eventIds) ? marker.eventIds.map(String) : []),
        ...(marker.eventId ? [String(marker.eventId)] : []),
      ]),
    ];

    const nextPollIds =
      extractObjectIds(req.body.pollIds, req.body.pollId) ?? existingPollIds;
    const nextCategoryIds =
      extractObjectIds(req.body.categoryIds, req.body.categoryId) ?? existingCategoryIds;
    const nextEventIds =
      extractObjectIds(req.body.eventIds, req.body.eventId) ?? existingEventIds;

    if (nextPollIds.length + nextCategoryIds.length + nextEventIds.length === 0) {
      return res
        .status(400)
        .json({ error: 'Please assign the marker to at least one poll, category, or event' });
    }

    if (!(await validateIds(Poll, nextPollIds))) {
      return res.status(400).json({ error: 'One or more selected polls do not exist' });
    }
    if (!(await validateIds(Category, nextCategoryIds))) {
      return res.status(400).json({ error: 'One or more selected categories do not exist' });
    }
    if (!(await validateIds(Event, nextEventIds))) {
      return res.status(400).json({ error: 'One or more selected events do not exist' });
    }

    marker.pollIds = nextPollIds;
    marker.categoryIds = nextCategoryIds;
    marker.eventIds = nextEventIds;
    marker.pollId = nextPollIds[0] || null;
    marker.categoryId = nextCategoryIds[0] || null;
    marker.eventId = nextEventIds[0] || null;
    marker.targetType = deriveTargetType(nextPollIds, nextCategoryIds, nextEventIds);

    await marker.save();
    const populated = await populateMarkerQuery(EventMarker.findById(marker._id)).lean();
    res.json(normalizeMarker(populated));
  } catch (err) {
    next(err);
  }
});

// DELETE /api/event-markers/:id - Delete event marker
router.delete('/:id', requireAdmin, async (req, res, next) => {
  try {
    const deleted = await EventMarker.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Event marker not found' });
    }
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

export default router;
