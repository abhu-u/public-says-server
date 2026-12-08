import mongoose from 'mongoose';
import Article from '../models/Article.js';
import Poll from '../models/Poll.js';
import Vote from '../models/Vote.js';
import Event from '../models/Event.js';
import { computeChartsVisible, computeResultsVisible } from './pollVisibility.js';

const CRAWLER_RE =
  /whatsapp|facebookexternalhit|facebot|twitterbot|linkedinbot|slackbot|telegrambot|discordbot|pinterest|applebot|googlebot|bingbot|iframely|embedly|vkshare|skypeuripreview|snapchat|redditbot|quora link preview|outbrain|crawler|spider|bot\b/i;

export function isSocialCrawler(userAgent = '') {
  return CRAWLER_RE.test(String(userAgent || ''));
}

export function getBaseUrl(req) {
  if (process.env.PUBLIC_APP_URL) {
    return process.env.PUBLIC_APP_URL.replace(/\/+$/, '');
  }
  const rawProto = req.get('x-forwarded-proto') || req.protocol || 'http';
  const proto = String(rawProto).split(',')[0].trim();
  const rawHost = req.get('x-forwarded-host') || req.get('host') || 'localhost:5000';
  const host = String(rawHost).split(',')[0].trim();
  return `${proto}://${host}`;
}

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildPollDescription(poll, totalVotes, fallbackExcerpt = '') {
  const resultsVisible = computeResultsVisible(poll, false);
  const chartsVisible = computeChartsVisible(poll, totalVotes, false);
  if (resultsVisible && chartsVisible && totalVotes > 0) {
    return `${totalVotes.toLocaleString()} ${totalVotes === 1 ? 'vote' : 'votes'} cast · Vote now & view live community results on Public Says.`;
  }
  if (fallbackExcerpt && fallbackExcerpt.trim()) {
    return fallbackExcerpt.trim();
  }
  return 'Vote now and join the community discussion on Public Says.';
}

export async function resolveArticleMeta(slug, baseUrl) {
  const article = await Article.findOne({ slug })
    .populate('categoryId', 'name slug')
    .lean();
  if (!article) return null;

  let poll = null;
  let totalVotes = 0;
  if (article.pollId) {
    poll = await Poll.findById(article.pollId).lean();
    if (poll) {
      totalVotes = await Vote.countDocuments({ pollId: poll._id });
    }
  }

  const targetPath = `/article/${article.slug}`;
  const title = poll?.question || article.title;
  const description = poll
    ? buildPollDescription(poll, totalVotes, article.excerpt)
    : article.excerpt || 'Read the full story and join the discussion on Public Says.';
  const versionTag = poll ? `${totalVotes}-${new Date(poll.updatedAt || article.updatedAt || Date.now()).getTime()}` : new Date(article.updatedAt || Date.now()).getTime();
  const imageUrl = `${baseUrl}/api/og/article/${encodeURIComponent(article.slug)}.png?v=${versionTag}`;

  return {
    title,
    description,
    imageUrl,
    imageAlt: title,
    pageUrl: `${baseUrl}${targetPath}`,
    targetPath,
    type: 'article',
  };
}

export async function resolvePollMeta(id, baseUrl) {
  if (!mongoose.isValidObjectId(id)) return null;
  const poll = await Poll.findById(id).lean();
  if (!poll) return null;

  const [totalVotes, linkedArticle] = await Promise.all([
    Vote.countDocuments({ pollId: poll._id }),
    Article.findOne({ pollId: poll._id, status: 'Published' }).select('slug title excerpt').lean(),
  ]);

  const targetPath = linkedArticle?.slug
    ? `/article/${linkedArticle.slug}`
    : `/embed/poll/${poll._id}`;
  const title = poll.question;
  const description = buildPollDescription(poll, totalVotes, linkedArticle?.excerpt || '');
  const versionTag = `${totalVotes}-${new Date(poll.updatedAt || Date.now()).getTime()}`;
  const imageUrl = `${baseUrl}/api/og/poll/${poll._id}.png?v=${versionTag}`;

  return {
    title,
    description,
    imageUrl,
    imageAlt: poll.question,
    pageUrl: `${baseUrl}${targetPath}`,
    targetPath,
    type: 'article',
  };
}

export async function resolveEventMeta(slug, baseUrl) {
  const event = await Event.findOne({ slug }).lean();
  if (!event) return null;

  const targetPath = `/event/${event.slug}`;
  const title = event.customTitle || event.name;
  const description =
    event.description?.trim() || 'Explore live polls and community insights for this event on Public Says.';
  const versionTag = new Date(event.updatedAt || Date.now()).getTime();
  const imageUrl = `${baseUrl}/api/og/event/${encodeURIComponent(event.slug)}.png?v=${versionTag}`;

  return {
    title,
    description,
    imageUrl,
    imageAlt: title,
    pageUrl: `${baseUrl}${targetPath}`,
    targetPath,
    type: 'website',
  };
}

export function buildOgMetaTags(meta) {
  const title = escapeHtml(meta.title);
  const desc = escapeHtml(meta.description);
  const img = escapeHtml(meta.imageUrl);
  const alt = escapeHtml(meta.imageAlt || meta.title);
  const url = escapeHtml(meta.pageUrl);
  const type = escapeHtml(meta.type || 'website');

  return [
    `<meta name="description" content="${desc}" />`,
    `<meta property="og:site_name" content="Public Says" />`,
    `<meta property="og:type" content="${type}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${desc}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${img}" />`,
    `<meta property="og:image:secure_url" content="${img}" />`,
    `<meta property="og:image:type" content="image/png" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${alt}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${desc}" />`,
    `<meta name="twitter:image" content="${img}" />`,
    `<meta name="twitter:image:alt" content="${alt}" />`,
  ].join('\n    ');
}

export function buildShareHtml(meta) {
  const title = escapeHtml(`${meta.title} — Public Says`);
  const tags = buildOgMetaTags(meta);
  const target = escapeHtml(meta.targetPath || '/');
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title}</title>
    ${tags}
  </head>
  <body style="font-family:system-ui,-apple-system,sans-serif;padding:24px;color:#001A4D;">
    <h1 style="font-size:20px;margin:0 0 8px;">${escapeHtml(meta.title)}</h1>
    <p style="font-size:14px;color:#334770;margin:0 0 16px;">${escapeHtml(meta.description)}</p>
    <a href="${target}" style="color:#FF5A00;font-weight:600;">Open on Public Says →</a>
  </body>
</html>`;
}

export function injectOgTagsIntoHtml(indexHtml, meta) {
  const title = escapeHtml(`${meta.title} — Public Says`);
  const tags = buildOgMetaTags(meta);
  // Strip any existing default og:/twitter:/description tags before injecting page-specific ones
  let out = indexHtml
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${title}</title>`)
    .replace(/<meta[^>]+(?:property=["']og:[^"']+["']|name=["'](?:twitter:[^"']+|description)["'])[^>]*>\s*/gi, '');
  out = out.replace(/<\/head>/i, `    ${tags}\n  </head>`);
  return out;
}
