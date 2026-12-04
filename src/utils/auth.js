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
  req.user = user;
  next();
}

