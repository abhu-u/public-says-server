import express from 'express';
import SitePage from '../models/SitePage.js';
import {
  DEFAULT_SITE_PAGES,
  DEFAULT_SITE_PAGES_MAP,
} from '../utils/defaultSitePages.js';
import { optionalAdminAuth, requireAdmin } from '../utils/adminAuth.js';
import {
  getCachedResponse,
  invalidatePublicCache,
  setCachedResponse,
} from '../utils/responseCache.js';

const router = express.Router();

function sanitizeRichHtml(html) {
  if (!html) return '';
  return String(html)
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
}

function mergeWithDefault(doc, def) {
  if (!doc && !def) return null;
  const base = def || {
    slug: doc.slug,
    routePath: `/page/${doc.slug}`,
    title: doc.title,
    subtitle: doc.subtitle || '',
    content: doc.content || '',
    group: 'Primary',
  };
  return {
    slug: base.slug,
    routePath: base.routePath,
    group: base.group || 'Primary',
    title: doc?.title ?? base.title,
    subtitle: doc?.subtitle ?? base.subtitle,
    content: doc?.content !== undefined ? doc.content : base.content,
    isVisible: doc?.isVisible !== undefined ? doc.isVisible : true,
    updatedBy: doc?.updatedBy || '',
    updatedAt: doc?.updatedAt || null,
    isCustomized: Boolean(doc),
  };
}

// GET /api/site-pages
router.get('/', optionalAdminAuth, async (req, res, next) => {
  try {
    const isAdmin = req.query.admin === 'true' && Boolean(req.admin);
    const cacheKey = !isAdmin ? 'site-pages:public' : null;
    if (cacheKey) {
      const hit = getCachedResponse(cacheKey);
      if (hit) {
        res.set('Cache-Control', 'public, max-age=120, stale-while-revalidate=300');
        return res.json(hit);
      }
    }
    res.set('Cache-Control', cacheKey ? 'public, max-age=120, stale-while-revalidate=300' : 'no-store');
    const docs = await SitePage.find().lean();
    const docMap = new Map(docs.map((d) => [d.slug, d]));

    const result = [];
    for (const def of DEFAULT_SITE_PAGES) {
      const merged = mergeWithDefault(docMap.get(def.slug), def);
      if (isAdmin || merged.isVisible) {
        result.push(merged);
      }
      docMap.delete(def.slug);
    }

    for (const doc of docMap.values()) {
      const merged = mergeWithDefault(doc, null);
      if (merged && (isAdmin || merged.isVisible)) {
        result.push(merged);
      }
    }

    if (cacheKey) {
      setCachedResponse(cacheKey, result, 120_000);
    }
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// GET /api/site-pages/:slug
router.get('/:slug', optionalAdminAuth, async (req, res, next) => {
  try {
    res.set('Cache-Control', 'no-store');
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const isAdmin = req.query.admin === 'true' && Boolean(req.admin);
    const [doc, def] = await Promise.all([
      SitePage.findOne({ slug }).lean(),
      Promise.resolve(DEFAULT_SITE_PAGES_MAP.get(slug) || null),
    ]);

    const merged = mergeWithDefault(doc, def);
    if (!merged || (!isAdmin && !merged.isVisible)) {
      return res.status(404).json({ error: 'Page not found' });
    }

    res.json(merged);
  } catch (err) {
    next(err);
  }
});

// PUT /api/site-pages/:slug
router.put('/:slug', requireAdmin, async (req, res, next) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const def = DEFAULT_SITE_PAGES_MAP.get(slug);
    if (!def && !/^[a-z0-9-]+$/.test(slug)) {
      return res.status(400).json({ error: 'Invalid page slug' });
    }

    const { title, subtitle = '', content = '', isVisible = true } = req.body || {};
    const cleanTitle = String(title || def?.title || '').trim();
    if (!cleanTitle) {
      return res.status(400).json({ error: 'Page title is required' });
    }

    const cleanSubtitle = String(subtitle || '').trim().slice(0, 400);
    const cleanContent = sanitizeRichHtml(content);
    const updatedBy = req.admin?.name || req.admin?.email || 'Admin';

    const saved = await SitePage.findOneAndUpdate(
      { slug },
      {
        $set: {
          slug,
          title: cleanTitle.slice(0, 160),
          subtitle: cleanSubtitle,
          content: cleanContent,
          isVisible: Boolean(isVisible),
          updatedBy,
        },
      },
      { upsert: true, new: true }
    ).lean();

    invalidatePublicCache('site-pages:');
    res.json(mergeWithDefault(saved, def));
  } catch (err) {
    next(err);
  }
});

// POST /api/site-pages/:slug/reset
router.post('/:slug/reset', requireAdmin, async (req, res, next) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const def = DEFAULT_SITE_PAGES_MAP.get(slug);
    if (!def) {
      return res.status(404).json({ error: 'Default template not found for this page' });
    }
    await SitePage.deleteOne({ slug });
    invalidatePublicCache('site-pages:');
    res.json(mergeWithDefault(null, def));
  } catch (err) {
    next(err);
  }
});

export default router;
