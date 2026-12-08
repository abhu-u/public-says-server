import express from 'express';
import Sponsorship from '../models/Sponsorship.js';
import { parsePagination, paginatedResponse } from '../utils/paginate.js';
import { requireAdmin } from '../utils/adminAuth.js';

const router = express.Router();

// GET /api/sponsorships
router.get('/', async (req, res, next) => {
  try {
    const { search, status, placement } = req.query;
    const filter = {};
    if (status) filter.status = status;
    if (placement) filter.placement = placement;
    if (search && search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = [{ sponsorName: regex }, { tagline: regex }, { notes: regex }];
    }

    const pagination = parsePagination(req.query);
    const total = await Sponsorship.countDocuments(filter);
    let query = Sponsorship.find(filter)
      .populate('categoryId', 'name slug')
      .populate('pollId', 'question status')
      .populate('eventId', 'name customTitle slug heroImage eventDate')
      .sort({ createdAt: -1 });

    if (pagination) query = query.skip(pagination.skip).limit(pagination.limit);
    const items = await query.lean();
    if (pagination) return res.json(paginatedResponse(items, total, pagination));
    res.json(items);
  } catch (err) {
    next(err);
  }
});

// GET /api/sponsorships/public - Active sponsorships for Homepage, Category Page, Events Page
router.get('/public', async (req, res, next) => {
  try {
    const { placement, categoryId } = req.query;
    const filter = { status: 'Active' };
    if (placement) {
      if (placement === 'Homepage') {
        filter.placement = { $in: ['Homepage', 'Homepage Banner'] };
      } else if (placement === 'Events Page') {
        filter.placement = { $in: ['Events Page', 'Event Page'] };
      } else {
        filter.placement = placement;
      }
    }
    if (categoryId) {
      filter.$or = [{ categoryId }, { categoryId: null }];
    }
    const items = await Sponsorship.find(filter)
      .populate('categoryId', 'name slug')
      .populate('pollId', 'question status')
      .populate('eventId', 'name customTitle slug heroImage eventDate description')
      .sort({ createdAt: -1 })
      .limit(10)
      .lean();
    res.json(items);
  } catch (err) {
    next(err);
  }
});

// POST /api/sponsorships
router.post('/', requireAdmin, async (req, res, next) => {
  try {
    const {
      sponsorName,
      tagline = '',
      logoUrl = '',
      websiteUrl = '',
      placement = 'Homepage',
      contentType = 'Sponsored Content',
      eventId = null,
      categoryId = null,
      pollId = null,
      budget = 0,
      impressions = 0,
      clicks = 0,
      status = 'Active',
      startDate = null,
      endDate = null,
      notes = '',
    } = req.body || {};

    if (!sponsorName || !String(sponsorName).trim()) {
      return res.status(400).json({ error: 'Sponsor name is required' });
    }

    const doc = await Sponsorship.create({
      sponsorName: String(sponsorName).trim(),
      tagline: String(tagline || '').trim(),
      logoUrl: String(logoUrl || '').trim(),
      websiteUrl: String(websiteUrl || '').trim(),
      placement,
      contentType,
      eventId: eventId || null,
      categoryId: categoryId || null,
      pollId: pollId || null,
      budget: Math.max(0, Number(budget) || 0),
      impressions: Math.max(0, Number(impressions) || 0),
      clicks: Math.max(0, Number(clicks) || 0),
      status,
      startDate: startDate ? new Date(startDate) : null,
      endDate: endDate ? new Date(endDate) : null,
      notes: String(notes || '').trim(),
    });

    const populated = await Sponsorship.findById(doc._id)
      .populate('categoryId', 'name slug')
      .populate('pollId', 'question status')
      .populate('eventId', 'name customTitle slug heroImage eventDate')
      .lean();
    res.status(201).json(populated);
  } catch (err) {
    next(err);
  }
});

// PUT /api/sponsorships/:id
router.put('/:id', requireAdmin, async (req, res, next) => {
  try {
    const doc = await Sponsorship.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Sponsorship not found' });

    const fields = [
      'sponsorName',
      'tagline',
      'logoUrl',
      'websiteUrl',
      'placement',
      'contentType',
      'status',
      'notes',
    ];
    for (const f of fields) {
      if (req.body[f] !== undefined) doc[f] = String(req.body[f] || '').trim();
    }
    if (!doc.sponsorName) {
      return res.status(400).json({ error: 'Sponsor name cannot be empty' });
    }
    if (req.body.eventId !== undefined) doc.eventId = req.body.eventId || null;
    if (req.body.categoryId !== undefined) doc.categoryId = req.body.categoryId || null;
    if (req.body.pollId !== undefined) doc.pollId = req.body.pollId || null;
    if (req.body.budget !== undefined) doc.budget = Math.max(0, Number(req.body.budget) || 0);
    if (req.body.impressions !== undefined)
      doc.impressions = Math.max(0, Number(req.body.impressions) || 0);
    if (req.body.clicks !== undefined) doc.clicks = Math.max(0, Number(req.body.clicks) || 0);
    if (req.body.startDate !== undefined)
      doc.startDate = req.body.startDate ? new Date(req.body.startDate) : null;
    if (req.body.endDate !== undefined)
      doc.endDate = req.body.endDate ? new Date(req.body.endDate) : null;

    await doc.save();
    const populated = await Sponsorship.findById(doc._id)
      .populate('categoryId', 'name slug')
      .populate('pollId', 'question status')
      .populate('eventId', 'name customTitle slug heroImage eventDate')
      .lean();
    res.json(populated);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/sponsorships/:id
router.delete('/:id', requireAdmin, async (req, res, next) => {
  try {
    const doc = await Sponsorship.findByIdAndDelete(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Sponsorship not found' });
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

export default router;

