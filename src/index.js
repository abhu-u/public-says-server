import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import path from 'path';
import { fileURLToPath } from 'url';

import categoriesRouter from './routes/categories.js';
import articlesRouter from './routes/articles.js';
import pollsRouter from './routes/polls.js';
import uploadRouter from './routes/upload.js';
import eventsRouter from './routes/events.js';
import moderationRouter from './routes/moderation.js';
import authRouter from './routes/auth.js';
import sponsorshipsRouter from './routes/sponsorships.js';
import siteConfigRouter from './routes/siteConfig.js';

import Category from './models/Category.js';
import Article from './models/Article.js';
import Poll from './models/Poll.js';
import Vote from './models/Vote.js';
import Event from './models/Event.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/public-says-v2';

app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use('/uploads', express.static(path.resolve(__dirname, '../uploads')));

app.get('/api/health', (req, res) => {
  res.json({ ok: true, dbState: mongoose.connection.readyState });
});

app.get('/api/dashboard', async (req, res, next) => {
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
app.use('/api/moderation', moderationRouter);
app.use('/api/auth', authRouter);
app.use('/api/sponsorships', sponsorshipsRouter);
app.use('/api/site-config', siteConfigRouter);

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

