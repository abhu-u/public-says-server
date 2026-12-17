import express from 'express';
import ContactMessage, {
  CONTACT_CATEGORIES,
  CONTACT_STATUSES,
} from '../models/ContactMessage.js';
import { optionalAuth } from '../utils/auth.js';
import { requireAdmin } from '../utils/adminAuth.js';
import { parsePagination, paginatedResponse } from '../utils/paginate.js';
import { contactLimiter } from '../utils/rateLimit.js';

const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// POST /api/contact - Public contact form submission
router.post('/', contactLimiter, optionalAuth, async (req, res, next) => {
  try {
    const {
      name,
      email,
      phone = '',
      category = 'General Inquiry',
      subject = '',
      message,
    } = req.body || {};

    const cleanName = String(name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPhone = String(phone || '').trim();
    const cleanSubject = String(subject || '').trim();
    const cleanMessage = String(message || '').trim();

    if (cleanName.length < 2) {
      return res.status(400).json({ error: 'Please enter your full name.' });
    }
    if (!EMAIL_RE.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (cleanPhone && cleanPhone.replace(/[^\d+]/g, '').length < 7) {
      return res.status(400).json({ error: 'Please enter a valid phone number or leave it blank.' });
    }
    if (cleanMessage.length < 5) {
      return res.status(400).json({ error: 'Please enter a message (at least 5 characters).' });
    }

    const safeCategory = CONTACT_CATEGORIES.includes(category)
      ? category
      : 'General Inquiry';

    const created = await ContactMessage.create({
      name: cleanName.slice(0, 120),
      email: cleanEmail.slice(0, 180),
      phone: cleanPhone.slice(0, 40),
      category: safeCategory,
      subject: cleanSubject.slice(0, 180),
      message: cleanMessage.slice(0, 4000),
      userId: req.user?._id || null,
    });

    res.status(201).json({
      ok: true,
      id: created._id,
      createdAt: created.createdAt,
      message: 'Your message has been received. Our team will get back to you soon.',
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/contact - Admin list of all contact submissions with filters & status counts
router.get('/', requireAdmin, async (req, res, next) => {
  try {
    const { search = '', status = '', category = '' } = req.query;
    const filter = {};

    if (status && CONTACT_STATUSES.includes(status)) {
      filter.status = status;
    }
    if (category && CONTACT_CATEGORIES.includes(category)) {
      filter.category = category;
    }
    if (search && String(search).trim()) {
      const regex = new RegExp(escapeRegex(String(search).trim()), 'i');
      filter.$or = [
        { name: regex },
        { email: regex },
        { phone: regex },
        { subject: regex },
        { message: regex },
      ];
    }

    const pagination = parsePagination(req.query) || { page: 1, limit: 20, skip: 0 };

    const [total, items, groupedStatuses] = await Promise.all([
      ContactMessage.countDocuments(filter),
      ContactMessage.find(filter)
        .populate('userId', 'name username email phone')
        .sort({ createdAt: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit)
        .lean(),
      ContactMessage.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
    ]);

    const statusCounts = { New: 0, 'In Review': 0, Resolved: 0, Archived: 0 };
    let totalAll = 0;
    for (const row of groupedStatuses) {
      if (row._id && statusCounts[row._id] !== undefined) {
        statusCounts[row._id] = row.count;
      }
      totalAll += row.count;
    }

    res.json({
      ...paginatedResponse(items, total, pagination),
      counts: {
        total: totalAll,
        new: statusCounts.New,
        inReview: statusCounts['In Review'],
        resolved: statusCounts.Resolved,
        archived: statusCounts.Archived,
      },
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/contact/:id - Update status or internal admin notes
router.patch('/:id', requireAdmin, async (req, res, next) => {
  try {
    const existing = await ContactMessage.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Contact message not found' });
    }

    const { status, adminNotes } = req.body || {};

    if (status !== undefined) {
      if (!CONTACT_STATUSES.includes(status)) {
        return res.status(400).json({ error: 'Invalid contact status' });
      }
      existing.status = status;
      if (status === 'Resolved') {
        existing.resolvedAt = new Date();
        existing.resolvedBy =
          req.adminUser?.name || req.adminUser?.email || 'Admin';
      } else {
        existing.resolvedAt = null;
        existing.resolvedBy = '';
      }
    }

    if (adminNotes !== undefined) {
      existing.adminNotes = String(adminNotes || '').trim().slice(0, 2000);
    }

    await existing.save();
    const updated = await ContactMessage.findById(existing._id)
      .populate('userId', 'name username email phone')
      .lean();

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/contact/:id - Remove a contact submission
router.delete('/:id', requireAdmin, async (req, res, next) => {
  try {
    const deleted = await ContactMessage.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Contact message not found' });
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
