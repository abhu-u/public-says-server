import express from 'express';
import User from '../models/User.js';
import Vote from '../models/Vote.js';
import VoteEvent from '../models/VoteEvent.js';
import Comment from '../models/Comment.js';
import Article from '../models/Article.js';
import Event from '../models/Event.js';
import { signToken, requireAuth } from '../utils/auth.js';

const router = express.Router();

// In-memory OTP store for dev/demo (keyed by normalized phone)
const otpStore = new Map();

function normalizePhone(phone) {
  return String(phone || '').replace(/\s+/g, '').trim();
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
      user = await User.create({
        phone,
        authProvider: 'phone_otp',
        name: (name && String(name).trim()) || `Voter ${phone.slice(-4)}`,
        ageGroup: ageGroup || '',
        gender: gender || '',
        location: location || '',
        consentGiven: Boolean(consentGiven),
        isVerified: true,
      });
    } else {
      if (name && String(name).trim()) user.name = String(name).trim();
      if (ageGroup !== undefined) user.ageGroup = ageGroup;
      if (gender !== undefined) user.gender = gender;
      if (location !== undefined) user.location = location;
      if (consentGiven !== undefined) user.consentGiven = Boolean(consentGiven);
      await user.save();
    }

    const token = signToken(user._id);
    res.json({ token, user });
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
      user = await User.create({
        email: cleanEmail,
        authProvider: provider,
        name: (name && String(name).trim()) || cleanEmail.split('@')[0],
        ageGroup: ageGroup || '',
        gender: gender || '',
        location: location || '',
        consentGiven: Boolean(consentGiven),
        isVerified: true,
      });
    } else {
      if (name && String(name).trim()) user.name = String(name).trim();
      if (location) user.location = location;
      await user.save();
    }

    const token = signToken(user._id);
    res.json({ token, user });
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
        .select('name customTitle description heroImage eventDate slug')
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
      ageGroup,
      gender,
      location,
      consentGiven,
      followedCategories,
      followedTags,
      notificationPrefs,
    } = req.body || {};

    const user = req.user;
    if (name !== undefined && String(name).trim()) user.name = String(name).trim();
    if (ageGroup !== undefined) user.ageGroup = ageGroup;
    if (gender !== undefined) user.gender = gender;
    if (location !== undefined) user.location = location;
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

