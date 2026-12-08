import express from 'express';
import EventMarker from '../models/EventMarker.js';
import Event from '../models/Event.js';
import Poll from '../models/Poll.js';
import Article from '../models/Article.js';
import { slugify } from '../utils/slugify.js';

const router = express.Router();

// GET /api/event-markers
router.get('/', async (_req, res, next) => {
  try {
    const items = await EventMarker.find().sort({ name: 1 }).lean();
    res.json(items);
  } catch (err) {
    next(err);
  }
});

// POST /api/event-markers
router.post('/', async (req, res, next) => {
  try {
    const { name, color, description } = req.body || {};
    if (!name?.trim()) {
      return res.status(400).json({ error: 'Marker name is required' });
    }
    const base = slugify(name.trim()) || 'marker';
    let slug = base;
    let i = 1;
    while (await EventMarker.exists({ slug })) {
      slug = `${base}-${++i}`;
    }

    const created = await EventMarker.create({
      name: name.trim(),
      slug,
      color: color?.trim() || '#FD4040',
      description: description?.trim() || '',
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

// PUT /api/event-markers/:id
router.put('/:id', async (req, res, next) => {
  try {
    const { name, color, description } = req.body || {};
    const update = {};
    if (name !== undefined) update.name = String(name).trim();
    if (color !== undefined) update.color = String(color).trim() || '#FD4040';
    if (description !== undefined) update.description = String(description).trim();

    const updated = await EventMarker.findByIdAndUpdate(
      req.params.id,
      { $set: update },
      { new: true, runValidators: true }
    );
    if (!updated) return res.status(404).json({ error: 'Marker not found' });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/event-markers/:id
router.delete('/:id', async (req, res, next) => {
  try {
    const deleted = await EventMarker.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Marker not found' });

    await Promise.all([
      Event.updateMany({ markerId: req.params.id }, { $set: { markerId: null } }),
      Poll.updateMany({ markerId: req.params.id }, { $set: { markerId: null } }),
      Article.updateMany({ markerId: req.params.id }, { $set: { markerId: null } }),
    ]);

    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

export default router;

