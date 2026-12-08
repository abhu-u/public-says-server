import express from 'express';
import User from '../models/User.js';
import { hashPassword, requireSuperAdmin } from '../utils/auth.js';
import {
  isSmtpConfigured,
  getRecentEmails,
  sendAdminInviteEmail,
  sendVerificationEmail,
  sendWelcomeEmail,
  sendPasswordResetEmail,
} from '../utils/mailer.js';

const router = express.Router();

export const ADMIN_ROLES = [
  { id: 'super_admin', label: 'Super Admin', description: 'Full platform, RBAC, and team management' },
  { id: 'admin', label: 'Admin', description: 'Manage articles, polls, events, categories, and moderation' },
  { id: 'editor', label: 'Editor', description: 'Create and publish articles, polls, and events' },
  { id: 'moderator', label: 'Moderator', description: 'Review abuse reports, comments, and blacklist' },
];

export const ALL_PERMISSIONS = [
  'manage_articles',
  'manage_polls',
  'manage_events',
  'manage_categories',
  'manage_moderation',
  'manage_placements',
  'view_analytics',
  'manage_admins',
];

function sanitizeUser(u) {
  const obj = u.toObject ? u.toObject() : { ...u };
  delete obj.passwordHash;
  delete obj.resetToken;
  delete obj.resetTokenExpires;
  return obj;
}

function checkAdminAccess(_req, _res, next) {
  next();
}

// GET /api/admin-users
router.get('/', requireSuperAdmin, async (_req, res, next) => {
  try {
    const admins = await User.find({
      $or: [
        { isSuperAdmin: true },
        { role: { $in: ['super_admin', 'admin', 'editor', 'moderator'] } },
      ],
    })
      .select('-passwordHash -resetToken -resetTokenExpires')
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      items: admins,
      roles: ADMIN_ROLES,
      permissions: ALL_PERMISSIONS,
      smtpConfigured: isSmtpConfigured(),
      recentEmails: getRecentEmails(),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin-users - Create admin account
router.post('/', requireSuperAdmin, async (req, res, next) => {
  try {
    const { name, email, password, role = 'admin', permissions = ALL_PERMISSIONS } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return res.status(400).json({ error: 'Valid email address is required' });
    }
    if (!['moderator', 'editor', 'admin', 'super_admin'].includes(role)) {
      return res.status(400).json({ error: 'Invalid admin role' });
    }
    const existing = await User.findOne({ email: cleanEmail });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    const tempPassword = password && String(password).length >= 6 ? String(password) : 'Admin@1234';
    const created = await User.create({
      name: (name && String(name).trim()) || cleanEmail.split('@')[0],
      email: cleanEmail,
      authProvider: 'email',
      passwordHash: hashPassword(tempPassword),
      role,
      permissions: Array.isArray(permissions) ? permissions : [],
      isVerified: true,
      isActive: true,
    });

    await sendAdminInviteEmail({
      to: cleanEmail,
      name: created.name,
      role,
      tempPassword,
    }).catch(() => {});

    res.status(201).json(sanitizeUser(created));
  } catch (err) {
    next(err);
  }
});

// PUT /api/admin-users/:id - Update admin account or active status
router.put('/:id', requireSuperAdmin, async (req, res, next) => {
  try {
    const { name, role, permissions, isActive } = req.body || {};
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'Admin account not found' });
    if (user.isSuperAdmin && isActive === false) {
      return res.status(400).json({ error: 'Super Admin accounts cannot be deactivated' });
    }

    if (name !== undefined && String(name).trim()) user.name = String(name).trim();
    if (role !== undefined) {
      if (!['user', 'moderator', 'editor', 'admin', 'super_admin'].includes(role)) {
        return res.status(400).json({ error: 'Invalid role' });
      }
      user.role = role;
    }
    if (permissions !== undefined) {
      user.permissions = Array.isArray(permissions) ? permissions : [];
    }
    if (isActive !== undefined) {
      user.isActive = Boolean(isActive);
    }

    await user.save();
    res.json(sanitizeUser(user));
  } catch (err) {
    next(err);
  }
});

// POST /api/admin-users/test-email - Test transactional email delivery/templates
router.post('/test-email', requireSuperAdmin, async (req, res, next) => {
  try {
    const { to, template = 'welcome', name = 'Admin Tester' } = req.body || {};
    const recipient = String(to || '').trim();
    if (!recipient || !recipient.includes('@')) {
      return res.status(400).json({ error: 'Valid recipient email is required' });
    }

    let result;
    if (template === 'verification') {
      result = await sendVerificationEmail({ to: recipient, name, code: '482910' });
    } else if (template === 'reset') {
      result = await sendPasswordResetEmail({
        to: recipient,
        name,
        resetUrl: 'http://localhost:5173/reset-password?token=demo-token',
        token: 'demo-token',
      });
    } else if (template === 'invite') {
      result = await sendAdminInviteEmail({
        to: recipient,
        name,
        role: 'admin',
        tempPassword: 'Temp@Password1',
      });
    } else {
      result = await sendWelcomeEmail({ to: recipient, name });
    }

    res.json({ ok: true, smtpConfigured: isSmtpConfigured(), email: result });
  } catch (err) {
    next(err);
  }
});

export default router;

