import crypto from 'crypto';
import User from '../models/User.js';

const SECRET = process.env.AUTH_SECRET || 'public-says-v2-dev-secret';

export function signToken(userId) {
  const payload = Buffer.from(
    JSON.stringify({ sub: String(userId), iat: Date.now() })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  if (sig !== expected) return null;
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

export async function optionalAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
  if (token) {
    const decoded = verifyToken(token);
    if (decoded?.sub) {
      req.user = await User.findById(decoded.sub).lean().catch(() => null);
    }
  }
  next();
}

export async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
  if (!token) {
    return res.status(401).json({ error: 'Please sign in to continue' });
  }
  const decoded = verifyToken(token);
  if (!decoded?.sub) {
    return res.status(401).json({ error: 'Invalid or expired session' });
  }
  const user = await User.findById(decoded.sub);
  if (!user) {
    return res.status(401).json({ error: 'User account not found' });
  }
  if (user.isActive === false) {
    return res.status(403).json({ error: 'This account has been deactivated' });
  }
  req.user = user;
  next();
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, key] = storedHash.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function isUserSuperAdmin(user) {
  return Boolean(
    user &&
      user.isActive !== false &&
      (user.isSuperAdmin === true || user.role === 'super_admin')
  );
}

export function isUserAdmin(user) {
  return Boolean(
    user &&
      user.isActive !== false &&
      (isUserSuperAdmin(user) || ['admin', 'editor', 'moderator'].includes(user.role))
  );
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    if (!roles.includes(req.user.role) && !isUserSuperAdmin(req.user)) {
      return res.status(403).json({ error: 'Insufficient permissions for this action' });
    }
    next();
  };
}

export function requireAdmin(req, res, next) {
  return requireAuth(req, res, () => {
    if (!isUserAdmin(req.user)) {
      return res.status(403).json({ error: 'Admin access required' });
    }
    next();
  });
}

export function requireSuperAdmin(req, res, next) {
  return requireAuth(req, res, () => {
    if (!isUserSuperAdmin(req.user)) {
      return res.status(403).json({ error: 'Super Admin access required' });
    }
    next();
  });
}

