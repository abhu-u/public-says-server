import express from 'express';
import mongoose from 'mongoose';
import Poll from '../models/Poll.js';
import Article from '../models/Article.js';
import Event from '../models/Event.js';
import Vote from '../models/Vote.js';
import { computeChartsVisible, computeResultsVisible } from '../utils/pollVisibility.js';
import { renderArticleOgPng, renderEventOgPng, renderPollOgPng } from '../utils/ogCard.js';
import { getBaseUrl } from '../utils/ogMeta.js';

const router = express.Router();

async function loadEnrichedPollForOg(pollId) {
  if (!mongoose.isValidObjectId(pollId)) return null;
  const poll = await Poll.findById(pollId).lean();
  if (!poll) return null;

  const voteAgg = await Vote.aggregate([
    { $match: { pollId: poll._id } },
    { $group: { _id: '$optionId', count: { $sum: 1 } } },
  ]);
  const countsMap = new Map(voteAgg.map((r) => [String(r._id), r.count]));
  let totalVotes = 0;
  for (const c of countsMap.values()) totalVotes += c;

  const resultsVisible = computeResultsVisible(poll, false);
  const chartsVisible = computeChartsVisible(poll, totalVotes, false);

  const options = (poll.options || []).map((opt) => ({
    ...opt,
    votes: resultsVisible && chartsVisible ? countsMap.get(String(opt._id)) || 0 : 0,
  }));

  return {
    ...poll,
    options,
    totalVotes,
    resultsHidden: !resultsVisible,
    chartsHidden: !chartsVisible,
  };
}

function sendPng(res, pngBuffer) {
  res.set('Content-Type', 'image/png');
  res.set('Cache-Control', 'public, max-age=300, s-maxage=300');
  return res.send(Buffer.from(pngBuffer));
}

// GET /api/og/poll/:id(.png)
router.get(['/poll/:id.png', '/poll/:id'], async (req, res, next) => {
  try {
    const rawId = req.params.id.replace(/\.png$/i, '');
    const poll = await loadEnrichedPollForOg(rawId);
    if (!poll) {
      return res.status(404).json({ error: 'Poll not found' });
    }
    const baseUrl = getBaseUrl(req).replace(/^https?:\/\//, '');
    const png = renderPollOgPng(poll, baseUrl);
    return sendPng(res, png);
  } catch (err) {
    next(err);
  }
});

// GET /api/og/article/:slug(.png)
router.get(['/article/:slug.png', '/article/:slug'], async (req, res, next) => {
  try {
    const slug = req.params.slug.replace(/\.png$/i, '');
    const article = await Article.findOne({ slug })
      .populate('categoryId', 'name slug')
      .lean();
    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }
    const cleanBase = getBaseUrl(req).replace(/^https?:\/\//, '');
    const shareLabel = `${cleanBase}/article/${article.slug}`;

    if (article.pollId) {
      const poll = await loadEnrichedPollForOg(article.pollId);
      if (poll) {
        const png = renderPollOgPng(poll, shareLabel);
        return sendPng(res, png);
      }
    }

    const png = renderArticleOgPng(article, shareLabel);
    return sendPng(res, png);
  } catch (err) {
    next(err);
  }
});

// GET /api/og/event/:slug(.png)
router.get(['/event/:slug.png', '/event/:slug'], async (req, res, next) => {
  try {
    const slug = req.params.slug.replace(/\.png$/i, '');
    const event = await Event.findOne({ slug }).lean();
    if (!event) {
      return res.status(404).json({ error: 'Event not found' });
    }
    const pollCount = await Poll.countDocuments({
      $or: [{ eventIds: event._id }, { eventId: event._id }],
    });
    const cleanBase = getBaseUrl(req).replace(/^https?:\/\//, '');
    const shareLabel = `${cleanBase}/event/${event.slug}`;
    const png = renderEventOgPng(event, pollCount, shareLabel);
    return sendPng(res, png);
  } catch (err) {
    next(err);
  }
});

export default router;
