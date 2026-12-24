import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import compression from 'compression';
import mongoose from 'mongoose';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

import categoriesRouter from './routes/categories.js';
import articlesRouter from './routes/articles.js';
import pollsRouter from './routes/polls.js';
import uploadRouter from './routes/upload.js';
import eventsRouter from './routes/events.js';
import eventMarkersRouter from './routes/eventMarkers.js';
import moderationRouter from './routes/moderation.js';
import authRouter from './routes/auth.js';
import adminAuthRouter from './routes/adminAuth.js';
import sponsorshipsRouter from './routes/sponsorships.js';
import siteConfigRouter from './routes/siteConfig.js';
import sitePagesRouter from './routes/sitePages.js';
import ogRouter from './routes/og.js';
import shareRouter from './routes/share.js';
import analyticsRouter from './routes/analytics.js';
import contactRouter from './routes/contact.js';
import {
  buildShareHtml,
  getBaseUrl,
  injectOgTagsIntoHtml,
  isSocialCrawler,
  resolveArticleMeta,
  resolveEventMeta,
  resolvePollMeta,
} from './utils/ogMeta.js';

import Category from './models/Category.js';
import Article from './models/Article.js';
import Poll from './models/Poll.js';
import Vote from './models/Vote.js';
import Event from './models/Event.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

import { requireAdmin } from './utils/adminAuth.js';
import { apiLimiter, authLimiter, uploadLimiter } from './utils/rateLimit.js';

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 5000;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/public-says-v2';

app.use(cors({ maxAge: 86400 }));
app.use(compression());
app.use(express.json({ limit: '2mb' }));
app.use('/uploads', express.static(path.resolve(__dirname, '../uploads'), { maxAge: '30d' }));

app.get('/api/health', (req, res) => {
  res.json({ ok: true, dbState: mongoose.connection.readyState });
});

app.use('/api', apiLimiter);
app.use('/api/auth', authLimiter);
app.use('/api/admin-auth', authLimiter);
app.use('/api/upload', uploadLimiter);

app.get('/api/dashboard', requireAdmin, async (req, res, next) => {
  try {
    const [categories, articles, publishedArticles, polls, votes, events] = await Promise.all([
      Category.countDocuments(),
      Article.countDocuments(),
      Article.countDocuments({ status: 'Published' }),
      Poll.countDocuments(),
      Vote.countDocuments(),
      Event.countDocuments(),
    ]);
    res.json({ categories, articles, publishedArticles, polls, votes, events });
  } catch (err) {
    next(err);
  }
});

app.use('/api/categories', categoriesRouter);
app.use('/api/articles', articlesRouter);
app.use('/api/polls', pollsRouter);
app.use('/api/upload', uploadRouter);
app.use('/api/events', eventsRouter);
app.use('/api/event-markers', eventMarkersRouter);
app.use('/api/moderation', moderationRouter);
app.use('/api/auth', authRouter);
app.use('/api/admin-auth', adminAuthRouter);
app.use('/api/sponsorships', sponsorshipsRouter);
app.use('/api/site-config', siteConfigRouter);
app.use('/api/site-pages', sitePagesRouter);
app.use('/api/og', ogRouter);
app.use('/api/share', shareRouter);
app.use('/api/analytics', analyticsRouter);
app.use('/api/contact', contactRouter);

// Serve SPA & inject dynamic Open Graph / Twitter Card meta tags for shared links
const clientDistDir = process.env.CLIENT_DIST_PATH
  ? path.resolve(process.env.CLIENT_DIST_PATH)
  : path.resolve(__dirname, '../../public-says-client/dist');
const clientIndexPath = path.join(clientDistDir, 'index.html');

function readClientIndexHtml() {
  try {
    if (fs.existsSync(clientIndexPath)) {
      return fs.readFileSync(clientIndexPath, 'utf8');
    }
  } catch {
    // ignore missing dist
  }
  return null;
}

if (fs.existsSync(clientDistDir)) {
  app.use(express.static(clientDistDir, { index: false }));
}

async function handlePublicMetaRoute(req, res, next, resolver) {
  try {
    const htmlTemplate = readClientIndexHtml();
    const isBot = isSocialCrawler(req.get('user-agent') || '');
    if (!htmlTemplate && !isBot) return next();

    const meta = await resolver(getBaseUrl(req));
    if (!meta) {
      if (htmlTemplate) return res.type('html').send(htmlTemplate);
      return next();
    }

    res.set('Content-Type', 'text/html; charset=utf-8');
    if (htmlTemplate) {
      return res.send(injectOgTagsIntoHtml(htmlTemplate, meta));
    }
    return res.send(buildShareHtml(meta));
  } catch (err) {
    next(err);
  }
}

app.get('/article/:slug', (req, res, next) =>
  handlePublicMetaRoute(req, res, next, (baseUrl) =>
    resolveArticleMeta(req.params.slug, baseUrl)
  )
);
app.get('/event/:slug', (req, res, next) =>
  handlePublicMetaRoute(req, res, next, (baseUrl) =>
    resolveEventMeta(req.params.slug, baseUrl)
  )
);
app.get('/embed/poll/:id', (req, res, next) =>
  handlePublicMetaRoute(req, res, next, (baseUrl) =>
    resolvePollMeta(req.params.id, baseUrl)
  )
);

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
    return next();
  }
  const html = readClientIndexHtml();
  if (!html) return next();
  return res.type('html').send(html);
});

// Error handler
app.use((err, req, res, next) => {
  console.error(err);
  if (err.name === 'ValidationError') {
    const messages = Object.values(err.errors).map((e) => e.message);
    return res.status(400).json({ error: messages.join(', ') });
  }
  if (err.code === 11000) {
    return res.status(409).json({ error: 'Duplicate entry exists' });
  }
  if (err.name === 'MulterError') {
    return res.status(400).json({ error: err.message });
  }
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

mongoose
  .connect(MONGO_URI)
  .then(() => {
    console.log('Connected to MongoDB:', MONGO_URI);
    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('MongoDB connection error:', err);
    process.exit(1);
  });

