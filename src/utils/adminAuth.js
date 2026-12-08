import crypto from 'crypto';
import AdminUser from '../models/AdminUser.js';

const ADMIN_SECRET =
  process.env.ADMIN_AUTH_SECRET ||
  process.env.AUTH_SECRET ||
  'public-says-v2-admin-dev-secret-change-me';

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 };

export function validatePasswordStrength(password) {
  const pwd = String(password || '');
  if (pwd.length < 10) {
    return 'Password must be at least 10 characters long';
  }
  if (!/[A-Z]/.test(pwd)) {
    return 'Password must include at least one uppercase letter';
  }
  if (!/[a-z]/.test(pwd)) {
    return 'Password must include at least one lowercase letter';
  }
  if (!/[0-9]/.test(pwd)) {
    return 'Password must include at least one number';
  }
  if (!/[^A-Za-z0-9]/.test(pwd)) {
    return 'Password must include at least one special character (e.g. !@#$%)';
  }
  return null;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64, SCRYPT_OPTIONS).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexDigest] = parts;
  if (!salt || !hexDigest) return false;
  try {
    const candidate = crypto.scryptSync(String(password), salt, 64, SCRYPT_OPTIONS);
    const expected = Buffer.from(hexDigest, 'hex');
    if (candidate.length !== expected.length) return false;
    return crypto.timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

export function signAdminToken(adminUser) {
  const now = Date.now();
  const payload = Buffer.from(
    JSON.stringify({
      sub: String(adminUser._id),
      role: adminUser.role,
      tv: 'admin_v1',
      iat: now,
      exp: now + TOKEN_TTL_MS,
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', ADMIN_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyAdminToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', ADMIN_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (decoded?.tv !== 'admin_v1' || !decoded?.sub) return null;
    if (!decoded.exp || decoded.exp <= Date.now()) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function extractAdminToken(req) {
  const adminHeader = req.headers['x-admin-authorization'] || '';
  if (typeof adminHeader === 'string' && adminHeader.startsWith('Bearer ')) {
    return adminHeader.slice(7).trim();
  }
  const authHeader = req.headers.authorization || '';
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

export async function optionalAdminAuth(req, _res, next) {
  const token = extractAdminToken(req);
  if (token) {
    const decoded = verifyAdminToken(token);
    if (decoded?.sub) {
      const admin = await AdminUser.findById(decoded.sub).lean().catch(() => null);
      if (admin && admin.isActive) {
        req.admin = admin;
      }
    }
  }
  next();
}

export async function requireAdmin(req, res, next) {
  const token = extractAdminToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Admin sign-in required' });
  }
  const decoded = verifyAdminToken(token);
  if (!decoded?.sub) {
    return res.status(401).json({ error: 'Invalid or expired admin session' });
  }
  const admin = await AdminUser.findById(decoded.sub);
  if (!admin) {
    return res.status(401).json({ error: 'Admin account not found' });
  }
  if (!admin.isActive) {
    return res.status(403).json({ error: 'Admin account has been suspended' });
  }
  if (admin.passwordChangedAt && decoded.iat < admin.passwordChangedAt.getTime()) {
    return res.status(401).json({ error: 'Password was updated. Please sign in again.' });
  }
  req.admin = admin;
  next();
}

export async function requireSuperAdmin(req, res, next) {
  await requireAdmin(req, res, () => {
    if (req.admin?.role !== 'super_admin') {
      return res.status(403).json({ error: 'Super Admin privileges required' });
    }
    next();
  });
}
