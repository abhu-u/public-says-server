import express from 'express';
import mongoose from 'mongoose';
import net from 'net';
import Poll from '../models/Poll.js';
import Article from '../models/Article.js';
import Event from '../models/Event.js';
import Vote from '../models/Vote.js';
import {
  computeAnswerRevealed,
  computeChartsVisible,
  computeResultsVisible,
  isPollClosedNow,
} from '../utils/pollVisibility.js';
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

  const isClosed = isPollClosedNow(poll);
  const resultsVisible = computeResultsVisible(poll, false);
  const chartsVisible = computeChartsVisible(poll, totalVotes, false);
  const isAnswerRevealed = computeAnswerRevealed(poll, false, false);

  const options = (poll.options || []).map((opt) => {
    const count = resultsVisible && chartsVisible ? countsMap.get(String(opt._id)) || 0 : 0;
    const pct =
      resultsVisible && chartsVisible && totalVotes > 0
        ? Math.round((count / totalVotes) * 100)
        : 0;
    return {
      ...opt,
      votes: count,
      percentage: pct,
    };
  });

  const correctAnswerConfig = isAnswerRevealed
    ? poll.correctAnswerConfig
    : {
        revealMode: poll.correctAnswerConfig?.revealMode || 'none',
        revealAt: poll.correctAnswerConfig?.revealAt || null,
        correctOptionId: null,
      };

  return {
    ...poll,
    options,
    correctAnswerConfig,
    isClosed,
    isAnswerRevealed,
    totalVotes: resultsVisible && chartsVisible ? totalVotes : 0,
    resultsVisible,
    resultsHidden: !resultsVisible,
    chartsVisible,
    chartsHidden: !chartsVisible,
  };
}

function sendPng(res, pngBuffer) {
  res.set('Content-Type', 'image/png');
  res.set('Cache-Control', 'public, max-age=300, s-maxage=300');
  return res.send(Buffer.from(pngBuffer));
}

function isPrivateHost(hostname) {
  const host = String(hostname || '').toLowerCase().trim();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    const parts = host.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
  }
  if (ipVersion === 6) {
    if (host === '::1' || host === '::' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) {
      return true;
    }
  }
  return false;
}

// GET /api/og/image?url=... - Same-origin CORS proxy for canvas share card generation
router.get('/image', async (req, res) => {
  try {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl) {
      return res.status(400).json({ error: 'Missing url parameter' });
    }
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return res.status(400).json({ error: 'Invalid URL' });
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return res.status(400).json({ error: 'Unsupported URL protocol' });
    }
    if (isPrivateHost(parsed.hostname)) {
      return res.status(403).json({ error: 'Disallowed host' });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let upstream;
    try {
      upstream = await fetch(parsed.toString(), {
        signal: controller.signal,
        redirect: 'follow',
      });
    } finally {
      clearTimeout(timer);
    }

    if (!upstream.ok) {
      return res.status(502).json({ error: 'Failed to fetch image' });
    }

    const contentType = String(upstream.headers.get('content-type') || '').split(';')[0].trim();
    if (!contentType.startsWith('image/')) {
      return res.status(415).json({ error: 'URL did not return an image' });
    }

    const contentLength = Number(upstream.headers.get('content-length') || 0);
    if (contentLength > 10 * 1024 * 1024) {
      return res.status(413).json({ error: 'Image too large' });
    }

    const arrayBuffer = await upstream.arrayBuffer();
    if (arrayBuffer.byteLength > 10 * 1024 * 1024) {
      return res.status(413).json({ error: 'Image too large' });
    }

    res.set('Content-Type', contentType);
    res.set('Cache-Control', 'public, max-age=86400, s-maxage=86400');
    res.set('Access-Control-Allow-Origin', '*');
    return res.send(Buffer.from(arrayBuffer));
  } catch {
    return res.status(502).json({ error: 'Unable to proxy image' });
  }
});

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
