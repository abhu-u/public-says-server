import express from 'express';
import AdminUser from '../models/AdminUser.js';
import {
  hashPassword,
  verifyPassword,
  validatePasswordStrength,
  signAdminToken,
  requireAdmin,
  requireSuperAdmin,
} from '../utils/adminAuth.js';

const router = express.Router();

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000; // 15 minutes

function sanitizeAdmin(doc) {
  if (!doc) return null;
  return {
    _id: doc._id,
    name: doc.name,
    email: doc.email,
    role: doc.role,
    isActive: doc.isActive,
    createdBy: doc.createdBy || null,
    lastLoginAt: doc.lastLoginAt || null,
    createdAt: doc.createdAt,
  };
}

// GET /api/admin-auth/bootstrap-status
router.get('/bootstrap-status', async (_req, res, next) => {
  try {
    const count = await AdminUser.countDocuments({ role: 'super_admin' });
    res.json({
      hasSuperAdmin: count > 0,
      webSetupEnabled: count === 0 && Boolean(process.env.SUPER_ADMIN_SETUP_KEY),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin-auth/setup-initial-super-admin (optional env-key gated bootstrap)
router.post('/setup-initial-super-admin', async (req, res, next) => {
  try {
    const configuredKey = process.env.SUPER_ADMIN_SETUP_KEY;
    if (!configuredKey) {
      return res.status(403).json({
        error: 'Web bootstrap is disabled. Run `npm run create-super-admin` on the server.',
      });
    }

    const existingSuperCount = await AdminUser.countDocuments({ role: 'super_admin' });
    if (existingSuperCount > 0) {
      return res.status(403).json({ error: 'Initial Super Admin already exists' });
    }

    const { setupKey, name, email, password } = req.body || {};
    if (String(setupKey || '') !== configuredKey) {
      return res.status(403).json({ error: 'Invalid setup key' });
    }

    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Valid email is required' });
    }

    const strengthError = validatePasswordStrength(password);
    if (strengthError) {
      return res.status(400).json({ error: strengthError });
    }

    const created = await AdminUser.create({
      name: (name && String(name).trim()) || 'Super Admin',
      email: cleanEmail,
      passwordHash: hashPassword(password),
      role: 'super_admin',
      isActive: true,
      createdBy: null,
    });

    const token = signAdminToken(created);
    res.status(201).json({ token, admin: sanitizeAdmin(created) });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin-auth/login
router.post('/login', async (req, res, next) => {
  try {
    const { email, password, portal = 'admin' } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const admin = await AdminUser.findOne({ email: cleanEmail }).select(
      '+passwordHash +failedLoginAttempts +lockUntil'
    );

    if (!admin) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    if (admin.lockUntil && admin.lockUntil.getTime() > Date.now()) {
      const minsLeft = Math.ceil((admin.lockUntil.getTime() - Date.now()) / 60000);
      return res.status(423).json({
        error: `Account temporarily locked due to failed logins. Try again in ${minsLeft} min.`,
      });
    }

    const ok = verifyPassword(password, admin.passwordHash);
    if (!ok) {
      const attempts = (admin.failedLoginAttempts || 0) + 1;
      admin.failedLoginAttempts = attempts;
      if (attempts >= MAX_FAILED_ATTEMPTS) {
        admin.lockUntil = new Date(Date.now() + LOCK_DURATION_MS);
        admin.failedLoginAttempts = 0;
      }
      await admin.save();
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    if (!admin.isActive) {
      return res.status(403).json({ error: 'Your admin account has been suspended' });
    }

    if (portal === 'super_admin' && admin.role !== 'super_admin') {
      return res.status(403).json({
        error: 'Super Admin privileges are required to sign in to this portal',
      });
    }

    admin.failedLoginAttempts = 0;
    admin.lockUntil = null;
    admin.lastLoginAt = new Date();
    await admin.save();

    const token = signAdminToken(admin);
    res.json({ token, admin: sanitizeAdmin(admin) });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin-auth/me
router.get('/me', requireAdmin, (req, res) => {
  res.json({ admin: sanitizeAdmin(req.admin) });
});

// POST /api/admin-auth/change-password
router.post('/change-password', requireAdmin, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current and new password are required' });
    }

    const fullAdmin = await AdminUser.findById(req.admin._id).select('+passwordHash');
    if (!fullAdmin || !verifyPassword(currentPassword, fullAdmin.passwordHash)) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }

    const strengthError = validatePasswordStrength(newPassword);
    if (strengthError) {
      return res.status(400).json({ error: strengthError });
    }

    fullAdmin.passwordHash = hashPassword(newPassword);
    fullAdmin.passwordChangedAt = new Date();
    await fullAdmin.save();
    const refreshedToken = signAdminToken(fullAdmin);
    res.json({ updated: true, token: refreshedToken });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin-auth/admins (Super Admin only)
router.get('/admins', requireSuperAdmin, async (req, res, next) => {
  try {
    const admins = await AdminUser.find({})
      .populate('createdBy', 'name email role')
      .sort({ createdAt: -1 })
      .lean();
    res.json(admins.map(sanitizeAdmin));
  } catch (err) {
    next(err);
  }
});

// POST /api/admin-auth/admins (Super Admin only)
router.post('/admins', requireSuperAdmin, async (req, res, next) => {
  try {
    const { name, email, password, role = 'admin' } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'Admin name is required' });
    }
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Valid email address is required' });
    }

    const targetRole = role === 'super_admin' ? 'super_admin' : 'admin';
    if (targetRole === 'super_admin' && req.admin.role !== 'super_admin') {
      return res.status(403).json({
        error: 'Only a Super Admin can create another Super Admin',
      });
    }

    const strengthError = validatePasswordStrength(password);
    if (strengthError) {
      return res.status(400).json({ error: strengthError });
    }

    const exists = await AdminUser.findOne({ email: cleanEmail }).lean();
    if (exists) {
      return res.status(409).json({ error: 'An admin account with this email already exists' });
    }

    const created = await AdminUser.create({
      name: String(name).trim(),
      email: cleanEmail,
      passwordHash: hashPassword(password),
      role: targetRole,
      isActive: true,
      createdBy: req.admin._id,
    });

    const populated = await AdminUser.findById(created._id)
      .populate('createdBy', 'name email role')
      .lean();

    res.status(201).json(sanitizeAdmin(populated));
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin-auth/admins/:id/status (Super Admin only)
router.patch('/admins/:id/status', requireSuperAdmin, async (req, res, next) => {
  try {
    const target = await AdminUser.findById(req.params.id);
    if (!target) {
      return res.status(404).json({ error: 'Admin account not found' });
    }
    if (String(target._id) === String(req.admin._id)) {
      return res.status(400).json({ error: 'You cannot suspend your own active session' });
    }
    if (target.role === 'super_admin' && req.admin.role !== 'super_admin') {
      return res.status(403).json({ error: 'Cannot modify a Super Admin account' });
    }

    const { isActive } = req.body || {};
    target.isActive = typeof isActive === 'boolean' ? isActive : !target.isActive;
    await target.save();

    const populated = await AdminUser.findById(target._id)
      .populate('createdBy', 'name email role')
      .lean();
    res.json(sanitizeAdmin(populated));
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin-auth/admins/:id/password (Super Admin only)
router.patch('/admins/:id/password', requireSuperAdmin, async (req, res, next) => {
  try {
    const target = await AdminUser.findById(req.params.id);
    if (!target) {
      return res.status(404).json({ error: 'Admin account not found' });
    }
    if (String(target._id) === String(req.admin._id)) {
      return res.status(400).json({
        error: 'Use "Change My Password" to update your own password',
      });
    }

    const { newPassword } = req.body || {};
    const strengthError = validatePasswordStrength(newPassword);
    if (strengthError) {
      return res.status(400).json({ error: strengthError });
    }

    target.passwordHash = hashPassword(newPassword);
    target.failedLoginAttempts = 0;
    target.lockUntil = null;
    target.passwordChangedAt = new Date();
    await target.save();

    res.json({ updated: true });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/admin-auth/admins/:id (Super Admin only)
router.delete('/admins/:id', requireSuperAdmin, async (req, res, next) => {
  try {
    if (String(req.params.id) === String(req.admin._id)) {
      return res.status(400).json({ error: 'You cannot delete your own Super Admin account' });
    }
    const deleted = await AdminUser.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Admin account not found' });
    }
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

export default router;
