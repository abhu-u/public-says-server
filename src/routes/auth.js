import express from 'express';
import crypto from 'crypto';
import User from '../models/User.js';
import Vote from '../models/Vote.js';
import VoteEvent from '../models/VoteEvent.js';
import Comment from '../models/Comment.js';
import Article from '../models/Article.js';
import Event from '../models/Event.js';
import { signToken, requireAuth, hashPassword, verifyPassword } from '../utils/auth.js';
import {
  sendWelcomeEmail,
  sendPasswordResetEmail,
  sendVerificationEmail,
  isSmtpConfigured,
} from '../utils/mailer.js';
import { lookupGeoFromRequest, placeFromRequest } from '../utils/geoip.js';
import { basename } from 'path/win32';

const router = express.Router();

// GET /api/auth/geo — state only. City stays on the server for analytics.
router.get('/geo', async (req, res) => {
  try {
    const geo = await lookupGeoFromRequest(req);
    res.json({ location: geo.location || '' });
  } catch {
    res.json({ location: '' });
  }
});

// In-memory OTP stores
const otpStore = new Map();
const emailOtpStore = new Map();

function normalizePhone(phone) {
  return String(phone || '').replace(/\s+/g, '').trim();
}

function parseAge(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 13 || n > 120) return null;
  return Math.round(n);
}

function deriveAgeGroup(age, fallback = '') {
  const n = parseAge(age);
  if (n === null) return fallback;
  if (n < 18) return '13-17';
  if (n <= 24) return '18-24';
  if (n <= 34) return '25-34';
  if (n <= 44) return '35-44';
  if (n <= 54) return '45-54';
  return '55+';
}

// POST /api/auth/request-otp
router.post('/request-otp', (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  if (!phone || phone.length < 8) {
    return res.status(400).json({ error: 'Please enter a valid phone number' });
  }
  const otp = String(Math.floor(100000 + Math.random() * 900000));
  otpStore.set(phone, { otp, expiresAt: Date.now() + 10 * 60 * 1000 });
  // Include demoOtp so testers can verify without an external SMS gateway
  res.json({ sent: true, phone, demoOtp: otp });
});

// POST /api/auth/verify-otp
router.post('/verify-otp', async (req, res, next) => {
  try {
    const phone = normalizePhone(req.body?.phone);
    const otp = String(req.body?.otp || '').trim();
    const record = otpStore.get(phone);

    if (!record || record.expiresAt < Date.now() || record.otp !== otp) {
      return res.status(400).json({ error: 'Invalid or expired OTP' });
    }
    otpStore.delete(phone);

    const { name, ageGroup, gender, location, consentGiven } = req.body || {};
    let user = await User.findOne({ phone });
    if (!user) {
      const place = await placeFromRequest(req, location);
      user = await User.create({
        phone,
        authProvider: 'phone_otp',
        name: (name && String(name).trim()) || `Voter ${phone.slice(-4)}`,
        age: parseAge(age),
        ageGroup: deriveAgeGroup(age, ageGroup || ''),
        gender: gender || '',
        location: place.location,
        country: country || '',
        city: (city && String(city).trim()) || place.city,
        consentGiven: Boolean(consentGiven),
        isVerified: true,
      });
    } else {
      if (name && String(name).trim()) user.name = String(name).trim();
      if (ageGroup !== undefined) user.ageGroup = ageGroup;
      if (gender !== undefined) user.gender = gender;
      if (location !== undefined) user.location = location;
      if (country !== undefined) user.country = String(country).trim();
      if (city !== undefined) user.city = String(city).trim();
      if (consentGiven !== undefined) user.consentGiven = Boolean(consentGiven);
      await user.save();
    }

    const token = signToken(user._id);
    res.json({ token, user });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/google - Real Google Sign-In / Sign-Up (ID token verification + dev fallback)
router.post('/google', async (req, res, next) => {
  try {
    const {
      credential,
      email: rawEmail,
      name: rawName,
      username,
      avatarUrl: rawAvatar,
      googleId: rawGoogleId,
      age,
      ageGroup,
      gender,
      location,
      country,
      city,
      consentGiven,
    } = req.body || {};

    let email = String(rawEmail || '').trim().toLowerCase();
    let name = String(rawName || '').trim();
    let avatarUrl = String(rawAvatar || '').trim();
    let googleId = String(rawGoogleId || '').trim();

    if (credential) {
      const verifyRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`
      );
    if (!verifyRes.ok) {
      return res.status(401).json({ error: 'Invalid Google credential' });
    }
    const info = await verifyRes.json();
    const expectedClientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
    if (expectedClientId && String(info.aud || '').trim() !== expectedClientId) {
      return res.status(401).json({ error: 'Google token audience mismatch' });
    }
    if (info.email_verified !== 'true' && info.email_verified !== true) {
      return res.status(401).json({ error: 'Google account email is not verified' });
    }
    email = String(info.email || '').trim().toLowerCase();
    name = String(info.name || name || email.split('@')[0]).trim();
    avatarUrl = String(info.picture || '').trim();
    googleId = String(info.sub || '').trim();
  }

  if (!email) {
    return res.status(400).json({ error: 'Google email is required' });
  }

  let user = await User.findOne({ $or: [{ email }, ...(googleId ? [{ googleId }] : [])] });
  let isNew = false;
  if (!user) {
    isNew = true;
    const place = await placeFromRequest(req, location);
    user = await User.create({
      email,
      googleId: googleId || undefined,
      avatarUrl,
      authProvider: 'google',
      name: name || email.split('@')[0],
      age: parseAge(age),
      ageGroup: deriveAgeGroup(age, ageGroup || ''),
      gender: gender || '',
      location: place.location,
      country: country || '',
      city: (city && String(city).trim()) || place.city,
      consentGiven: Boolean(consentGiven),
      isVerified: true,
    });
  } else {
    if (user.isActive === false) {
      return res.status(403).json({ error: 'This account has been deactivated' });
    }
    if (googleId && !user.googleId) user.googleId = googleId;
    if (avatarUrl && !user.avatarUrl) user.avatarUrl = avatarUrl;
    if (name && !user.name) user.name = name;
    if (location) user.location = location;
    if (country) user.country = country;
    if (city) user.city = city;
    await user.save();
  }

  if (isNew) {
    sendWelcomeEmail({ to: email, name: user.name }).catch(() => { });
  }

  const token = signToken(user._id);
  res.json({ token, user, isNew });
} catch (err) {
  next(err);
}
});

// POST /api/auth/send-email-otp - Send 6-digit verification code before creating account
router.post('/send-email-otp', async (req, res, next) => {
  try {
    const {
      name,
      email: rawEmail,
      password,
      age = null,
      ageGroup = '',
      gender = '',
      location = '',
      country = '',
      city = '',
      consentGiven = true,
    } = req.body || {};

    const email = String(rawEmail || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Valid email address is required' });
    }
    if (!password || String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    const displayName = (name && String(name).trim()) || email.split('@')[0];
    const place = await placeFromRequest(req, location);

    emailOtpStore.set(email, {
      code,
      expiresAt: Date.now() + 10 * 60 * 1000,
      payload: {
        name: displayName,
        username: (username && String(username).trim()) || '',
        email,
        passwordHash: hashPassword(String(password)),
        age: parseAge(age),
        ageGroup: deriveAgeGroup(age, ageGroup || ''),
        gender: gender || '',
        location: place.location,
        country: country || '',
        city: (city && String(city).trim()) || place.city,
        consentGiven: Boolean(consentGiven),
      },
    });

    await sendVerificationEmail({ to: email, name: displayName, code });

    res.json({
      sent: true,
      email,
      smtpConfigured: isSmtpConfigured(),
      ...(isSmtpConfigured() ? {} : { demoOtp: code }),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/verify-email-otp - Verify 6-digit OTP and create user account
router.post('/verify-email-otp', async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    const record = emailOtpStore.get(email);

    if (!record || record.expiresAt < Date.now() || record.code !== code) {
      return res.status(400).json({ error: 'Invalid or expired verification code' });
    }

    const existing = await User.findOne({ email });
    if (existing) {
      emailOtpStore.delete(email);
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    const user = await User.create({
      ...record.payload,
      authProvider: 'email',
      isVerified: true,
    });
    emailOtpStore.delete(email);

    sendWelcomeEmail({ to: email, name: user.name }).catch(() => { });
    const token = signToken(user._id);
    const safeUser = user.toObject();
    delete safeUser.passwordHash;
    res.status(201).json({ token, user: safeUser });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/register - Email + Password registration
router.post('/register', async (req, res, next) => {
  try {
    const {
      name,
      email: rawEmail,
      password,
      age = null,
      ageGroup = '',
      gender = '',
      location = '',
      country = '',
      city = '',
      consentGiven = true,
    } = req.body || {};
    const email = String(rawEmail || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Valid email address is required' });
    }
    if (!password || String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }
    const place = await placeFromRequest(req, location);
    const user = await User.create({
      name: (name && String(name).trim()) || email.split('@')[0],
      username: (username && String(username).trim()) || '',
      email,
      authProvider: 'email',
      passwordHash: hashPassword(String(password)),
      age: parseAge(age),
      ageGroup: deriveAgeGroup(age, ageGroup || ''),
      gender: gender || '',
      location: place.location,
      city: place.city,
      consentGiven: Boolean(consentGiven),
      isVerified: true,
    });
    sendWelcomeEmail({ to: email, name: user.name }).catch(() => { });
    const token = signToken(user._id);
    const safeUser = user.toObject();
    delete safeUser.passwordHash;
    res.status(201).json({ token, user: safeUser });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login - Email + Password login (for Admin & registered accounts)
router.post('/login', async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }
    const user = await User.findOne({ email });
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    if (user.isActive === false) {
      return res.status(403).json({ error: 'This account has been deactivated' });
    }
    const token = signToken(user._id);
    const safeUser = user.toObject();
    delete safeUser.passwordHash;
    res.json({ token, user: safeUser });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/forgot-password
router.post('/forgot-password', async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const user = await User.findOne({ email });
    if (!user) {
      return res.json({ sent: true });
    }
    const resetToken = crypto.randomBytes(20).toString('hex');
    user.resetToken = resetToken;
    user.resetTokenExpires = new Date(Date.now() + 60 * 60 * 1000);
    await user.save();

    const origin = (
      process.env.CLIENT_URL ||
      process.env.PUBLIC_APP_URL ||
      req.get('origin') ||
      `${req.protocol}://${req.get('host')}`
    ).replace(/\/+$/, '');
    await sendPasswordResetEmail({
      to: email,
      name: user.name,
      resetUrl: `${origin}/reset-password?token=${resetToken}`,
      token: resetToken,
    }).catch(() => { });

    res.json({ sent: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/reset-password
router.post('/reset-password', async (req, res, next) => {
  try {
    const { token, password } = req.body || {};
    if (!token || !password || String(password).length < 6) {
      return res.status(400).json({ error: 'Valid reset token and password (6+ chars) required' });
    }
    const user = await User.findOne({
      resetToken: String(token),
      resetTokenExpires: { $gt: new Date() },
    });
    if (!user) {
      return res.status(400).json({ error: 'Invalid or expired reset token' });
    }
    user.passwordHash = hashPassword(String(password));
    user.resetToken = '';
    user.resetTokenExpires = null;
    await user.save();
    res.json({ reset: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/social - Google / Facebook / X sign-in
router.post('/social', async (req, res, next) => {
  try {
    const { provider, email, name, ageGroup, gender, location, consentGiven } = req.body || {};
    if (!['google', 'facebook', 'x'].includes(provider)) {
      return res.status(400).json({ error: 'Unsupported social provider' });
    }
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail) {
      return res.status(400).json({ error: 'Email is required for social sign-in' });
    }

    let user = await User.findOne({ email: cleanEmail });
    if (!user) {
      const place = await placeFromRequest(req, location);
      user = await User.create({
        email: cleanEmail,
        authProvider: provider,
        name: (name && String(name).trim()) || cleanEmail.split('@')[0],
        age: parseAge(age),
        ageGroup: deriveAgeGroup(age, ageGroup || ''),
        gender: gender || '',
        location: place.location,
        country: country || '',
        city: (city && String(city).trim()) || place.city,
        consentGiven: Boolean(consentGiven),
        isVerified: true,
      });
    } else {
      if (name && String(name).trim()) user.name = String(name).trim();
      if (location) user.location = location;
      if (country) user.country = country;
      if (city) user.city = city;
      await user.save();
    }

    const token = signToken(user._id);
    res.json({ token, user });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/google - Real Google Sign-In / Sign-Up (ID token verification + dev fallback)
router.post('/google', async (req, res, next) => {
  try {
    const {
      credential,
      email: rawEmail,
      name: rawName,
      avatarUrl: rawAvatar,
      googleId: rawGoogleId,
      age,
      ageGroup,
      gender,
      location,
      country,
      city,
      consentGiven,
    } = req.body || {};

    let email = String(rawEmail || '').trim().toLowerCase();
    let name = String(rawName || '').trim();
    let avatarUrl = String(rawAvatar || '').trim();
    let googleId = String(rawGoogleId || '').trim();

    if (credential) {
      const verifyRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`
      );
      if (!verifyRes.ok) {
        return res.status(401).json({ error: 'Invalid Google credential' });
      }
      const info = await verifyRes.json();
      const expectedClientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
      if (expectedClientId && String(info.aud || '').trim() !== expectedClientId) {
        return res.status(401).json({ error: 'Google token audience mismatch' });
      }
      if (info.email_verified !== 'true' && info.email_verified !== true) {
        return res.status(401).json({ error: 'Google account email is not verified' });
      }
      email = String(info.email || '').trim().toLowerCase();
      name = String(info.name || name || email.split('@')[0]).trim();
      avatarUrl = String(info.picture || '').trim();
      googleId = String(info.sub || '').trim();
    }

    if (!email) {
      return res.status(400).json({ error: 'Google email is required' });
    }

    let user = await User.findOne({ $or: [{ email }, ...(googleId ? [{ googleId }] : [])] });
    let isNew = false;
    if (!user) {
      isNew = true;
      const place = await placeFromRequest(req, location);
      user = await User.create({
        email,
        googleId: googleId || undefined,
        avatarUrl,
        authProvider: 'google',
        name: name || email.split('@')[0],
        username: (username && String(username).trim()) || '',
        age: parseAge(age),
        ageGroup: deriveAgeGroup(age, ageGroup || ''),
        gender: gender || '',
        location: place.location,
        country: country || '',
        city: (city && String(city).trim()) || place.city,
        consentGiven: Boolean(consentGiven),
        isVerified: true,
      });
    } else {
      if (user.isActive === false) {
        return res.status(403).json({ error: 'This account has been deactivated' });
      }
      if (googleId && !user.googleId) user.googleId = googleId;
      if (avatarUrl && !user.avatarUrl) user.avatarUrl = avatarUrl;
      if (name && !user.name) user.name = name;
      if (username && String(username).trim()) user.username = String(username).trim();
      if (location) user.location = location;
      if (country) user.country = country;
      if (city) user.city = city;
      await user.save();
    }

    if (isNew) {
      sendWelcomeEmail({ to: email, name: user.name }).catch(() => { });
    }

    const token = signToken(user._id);
    res.json({ token, user, isNew });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/send-email-otp - Send 6-digit verification code before creating account
router.post('/send-email-otp', async (req, res, next) => {
  try {
    const {
      name,
      email: rawEmail,
      password,
      age = null,
      ageGroup = '',
      gender = '',
      location = '',
      country = '',
      city = '',
      consentGiven = true,
    } = req.body || {};

    const email = String(rawEmail || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Valid email address is required' });
    }
    if (!password || String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    const displayName = (name && String(name).trim()) || email.split('@')[0];
    const place = await placeFromRequest(req, location);

    emailOtpStore.set(email, {
      code,
      expiresAt: Date.now() + 10 * 60 * 1000,
      payload: {
        name: displayName,
        username: (username && String(username).trim()) || '',
        email,
        passwordHash: hashPassword(String(password)),
        age: parseAge(age),
        ageGroup: deriveAgeGroup(age, ageGroup || ''),
        gender: gender || '',
        location: place.location,
        country: country || '',
        city: (city && String(city).trim()) || place.city,
        consentGiven: Boolean(consentGiven),
      },
    });

    await sendVerificationEmail({ to: email, name: displayName, code });

    res.json({
      sent: true,
      email,
      smtpConfigured: isSmtpConfigured(),
      ...(isSmtpConfigured() ? {} : { demoOtp: code }),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/verify-email-otp - Verify 6-digit OTP and create user account
router.post('/verify-email-otp', async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    const record = emailOtpStore.get(email);

    if (!record || record.expiresAt < Date.now() || record.code !== code) {
      return res.status(400).json({ error: 'Invalid or expired verification code' });
    }

    const existing = await User.findOne({ email });
    if (existing) {
      emailOtpStore.delete(email);
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    const user = await User.create({
      ...record.payload,
      authProvider: 'email',
      isVerified: true,
    });
    emailOtpStore.delete(email);

    sendWelcomeEmail({ to: email, name: user.name }).catch(() => { });
    const token = signToken(user._id);
    const safeUser = user.toObject();
    delete safeUser.passwordHash;
    res.status(201).json({ token, user: safeUser });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/register - Email + Password registration
router.post('/register', async (req, res, next) => {
  try {
    const {
      name,
      email: rawEmail,
      password,
      age = null,
      ageGroup = '',
      gender = '',
      location = '',
      country = '',
      city = '',
      consentGiven = true,
    } = req.body || {};
    const email = String(rawEmail || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Valid email address is required' });
    }
    if (!password || String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }
    const place = await placeFromRequest(req, location);
    const user = await User.create({
      name: (name && String(name).trim()) || email.split('@')[0],
      username: (username && String(username).trim()) || '',
      email,
      authProvider: 'email',
      passwordHash: hashPassword(String(password)),
      age: parseAge(age),
      ageGroup: deriveAgeGroup(age, ageGroup || ''),
      gender: gender || '',
      location: place.location,
      city: place.city,
      consentGiven: Boolean(consentGiven),
      isVerified: true,
    });
    sendWelcomeEmail({ to: email, name: user.name }).catch(() => { });
    const token = signToken(user._id);
    const safeUser = user.toObject();
    delete safeUser.passwordHash;
    res.status(201).json({ token, user: safeUser });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login - Email + Password login (for Admin & registered accounts)
router.post('/login', async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }
    const user = await User.findOne({ email });
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    if (user.isActive === false) {
      return res.status(403).json({ error: 'This account has been deactivated' });
    }
    const token = signToken(user._id);
    const safeUser = user.toObject();
    delete safeUser.passwordHash;
    res.json({ token, user: safeUser });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/forgot-password
router.post('/forgot-password', async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const user = await User.findOne({ email });
    if (!user) {
      return res.json({ sent: true });
    }
    const resetToken = crypto.randomBytes(20).toString('hex');
    user.resetToken = resetToken;
    user.resetTokenExpires = new Date(Date.now() + 60 * 60 * 1000);
    await user.save();

    const origin = (
      process.env.CLIENT_URL ||
      process.env.PUBLIC_APP_URL ||
      req.get('origin') ||
      `${req.protocol}://${req.get('host')}`
    ).replace(/\/+$/, '');
    await sendPasswordResetEmail({
      to: email,
      name: user.name,
      resetUrl: `${origin}/reset-password?token=${resetToken}`,
      token: resetToken,
    }).catch(() => { });

    res.json({ sent: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/reset-password
router.post('/reset-password', async (req, res, next) => {
  try {
    const { token, password } = req.body || {};
    if (!token || !password || String(password).length < 6) {
      return res.status(400).json({ error: 'Valid reset token and password (6+ chars) required' });
    }
    const user = await User.findOne({
      resetToken: String(token),
      resetTokenExpires: { $gt: new Date() },
    });
    if (!user) {
      return res.status(400).json({ error: 'Invalid or expired reset token' });
    }
    user.passwordHash = hashPassword(String(password));
    user.resetToken = '';
    user.resetTokenExpires = null;
    await user.save();
    res.json({ reset: true });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me - Current user profile, badges, stats & private opinion history
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const [user, opinionHistory, currentVotes, commentsPosted, timelineEvents] = await Promise.all([
      User.findById(req.user._id).populate('followedCategories', 'name slug').lean(),
      VoteEvent.find({ userId: req.user._id })
        .populate('pollId', 'question status')
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      Vote.find({ userId: req.user._id }).lean(),
      Comment.countDocuments({ userId: req.user._id, moderationStatus: { $ne: 'permanently_deleted' } }),
      Event.find()
        .select('name customTitle description heroImage eventDate slug markerId')
        .populate('markerId', 'name slug color description')
        .sort({ eventDate: 1 })
        .limit(30)
        .lean(),
    ]);

    const pollIds = currentVotes.map((v) => v.pollId);
    let topCategory = null;
    let categoriesExplored = 0;
    let majorityMatches = 0;

    if (pollIds.length > 0) {
      const [linkedArticles, allPollVotes] = await Promise.all([
        Article.find({ pollId: { $in: pollIds } })
          .populate('categoryId', 'name')
          .select('pollId categoryId')
          .lean(),
        Vote.aggregate([
          { $match: { pollId: { $in: pollIds } } },
          { $group: { _id: { pollId: '$pollId', optionId: '$optionId' }, count: { $sum: 1 } } },
        ]),
      ]);

      const catCounts = new Map();
      for (const art of linkedArticles) {
        const name = art.categoryId?.name;
        if (name) catCounts.set(name, (catCounts.get(name) || 0) + 1);
      }
      categoriesExplored = catCounts.size;
      let maxCatCount = 0;
      for (const [name, c] of catCounts.entries()) {
        if (c > maxCatCount) {
          maxCatCount = c;
          topCategory = name;
        }
      }

      // Compute majority leader per poll
      const leaderByPoll = new Map();
      for (const row of allPollVotes) {
        const pid = String(row._id.pollId);
        const cur = leaderByPoll.get(pid);
        if (!cur || row.count > cur.count) {
          leaderByPoll.set(pid, { optionId: String(row._id.optionId), count: row.count });
        }
      }
      for (const v of currentVotes) {
        const leader = leaderByPoll.get(String(v.pollId));
        if (leader && leader.optionId === String(v.optionId)) {
          majorityMatches += 1;
        }
      }
    }

    const stats = {
      uniquePollsVoted: currentVotes.length,
      totalVoteEvents: opinionHistory.length,
      voteChanges: opinionHistory.filter((e) => e.isChange).length,
      commentsPosted,
      categoriesExplored,
      topCategory,
      majorityMatches,
      consensusRate:
        currentVotes.length > 0
          ? Math.round((majorityMatches / currentVotes.length) * 100)
          : 0,
    };

    res.json({ user, opinionHistory, stats, timelineEvents });
  } catch (err) {
    next(err);
  }
});

// PUT /api/auth/me - Update profile, followed categories/tags, notification preferences
router.put('/me', requireAuth, async (req, res, next) => {
  try {
    const {
      name,
      username,
      age,
      ageGroup,
      gender,
      location,
      country,
      city,
      consentGiven,
      followedCategories,
      followedTags,
      notificationPrefs,
    } = req.body || {};

    const user = req.user;
    if (name !== undefined && String(name).trim()) user.name = String(name).trim();
    if (username !== undefined) user.username = String(username).trim();
    if (age !== undefined) {
      const parsedAge = parseAge(age);
      user.age = parsedAge;
      if (parsedAge !== null) user.ageGroup = deriveAgeGroup(parsedAge);
    }
    if (ageGroup !== undefined && age === undefined) user.ageGroup = ageGroup;
    if (gender !== undefined) user.gender = gender;
    if (location !== undefined) user.location = location;
    if (country !== undefined) user.country = String(country).trim();
    if (city !== undefined) user.city = String(city).trim();
    if (consentGiven !== undefined) user.consentGiven = Boolean(consentGiven);
    if (Array.isArray(followedCategories)) user.followedCategories = followedCategories;
    if (Array.isArray(followedTags)) {
      user.followedTags = [...new Set(followedTags.map((t) => String(t).trim()).filter(Boolean))];
    }
    if (notificationPrefs && typeof notificationPrefs === 'object') {
      user.notificationPrefs = {
        ...user.notificationPrefs?.toObject?.(),
        ...notificationPrefs,
      };
    }

    await user.save();
    const populated = await User.findById(user._id)
      .populate('followedCategories', 'name slug')
      .lean();
    res.json({ user: populated });
  } catch (err) {
    next(err);
  }
});

export default router;

