import express from 'express';
import {
  buildShareHtml,
  getBaseUrl,
  isSocialCrawler,
  resolveArticleMeta,
  resolveEventMeta,
  resolvePollMeta,
} from '../utils/ogMeta.js';

const router = express.Router();

function handleShareResponse(req, res, meta) {
  if (!meta) {
    return res.status(404).send('Not found');
  }
  const ua = req.get('user-agent') || '';
  if (isSocialCrawler(ua)) {
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.set('Cache-Control', 'public, max-age=120');
    return res.send(buildShareHtml(meta));
  }
  return res.redirect(302, meta.targetPath || '/');
}

// GET /api/share/article/:slug
router.get('/article/:slug', async (req, res, next) => {
  try {
    const baseUrl = getBaseUrl(req);
    const meta = await resolveArticleMeta(req.params.slug, baseUrl);
    return handleShareResponse(req, res, meta);
  } catch (err) {
    next(err);
  }
});

// GET /api/share/poll/:id
router.get('/poll/:id', async (req, res, next) => {
  try {
    const baseUrl = getBaseUrl(req);
    const meta = await resolvePollMeta(req.params.id, baseUrl);
    return handleShareResponse(req, res, meta);
  } catch (err) {
    next(err);
  }
});

// GET /api/share/event/:slug
router.get('/event/:slug', async (req, res, next) => {
  try {
    const baseUrl = getBaseUrl(req);
    const meta = await resolveEventMeta(req.params.slug, baseUrl);
    return handleShareResponse(req, res, meta);
  } catch (err) {
    next(err);
  }
});

export default router;
