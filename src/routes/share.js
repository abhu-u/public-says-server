import express from 'express';
import Article from '../models/Article.js';
import Poll from '../models/Poll.js';
import Vote from '../models/Vote.js';

const router = express.Router();

function esc(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getBaseOrigin(req) {
  return `${req.protocol}://${req.get('host')}`;
}

function getClientUrl() {
  return process.env.CLIENT_URL || 'http://localhost:5173';
}

function renderOgHtml({ title, description, imageUrl, targetUrl }) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="Public Says" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:image" content="${esc(imageUrl)}" />
  <meta property="og:url" content="${esc(targetUrl)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(description)}" />
  <meta name="twitter:image" content="${esc(imageUrl)}" />
  <meta http-equiv="refresh" content="0;url=${esc(targetUrl)}" />
</head>
<body>
  <p>Redirecting to <a href="${esc(targetUrl)}">${esc(title)}</a>…</p>
  <script>window.location.replace(${JSON.stringify(targetUrl)});</script>
</body>
</html>`;
}

// GET /api/share/image/badge/:id.svg
router.get('/image/badge/:id.svg', (req, res) => {
  const title = String(req.query.title || 'Achievement Unlocked').slice(0, 60);
  const desc = String(req.query.desc || 'Earned on Public Says').slice(0, 90);
  const color = /^#[0-9A-Fa-f]{6}$/.test(String(req.query.color || ''))
    ? req.query.color
    : '#FF5A00';
  const user = String(req.query.user || 'Public Says Voter').slice(0, 40);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#FFF2EB"/>
  <rect x="60" y="48" width="1080" height="534" rx="32" fill="#FFFFFF" stroke="#FFD5BF" stroke-width="3"/>
  <rect x="60" y="48" width="1080" height="16" rx="8" fill="${esc(color)}"/>
  <text x="110" y="130" font-family="Arial, sans-serif" font-size="26" font-weight="bold" fill="#FF5A00">PUBLIC SAYS · BADGE UNLOCKED</text>
  <text x="110" y="250" font-family="Arial, sans-serif" font-size="56" font-weight="bold" fill="#001A4D">${esc(title)}</text>
  <text x="110" y="320" font-family="Arial, sans-serif" font-size="30" fill="#334870">${esc(desc)}</text>
  <rect x="110" y="430" width="380" height="64" rx="32" fill="#FFF2EB"/>
  <text x="142" y="471" font-family="Arial, sans-serif" font-size="24" font-weight="bold" fill="#001A4D">Earned by ${esc(user)}</text>
</svg>`;

  res.setHeader('Content-Type', 'image/svg+xml');
  res.send(svg);
});

// GET /api/share/image/poll/:id.svg
router.get('/image/poll/:id.svg', async (req, res, next) => {
  try {
    const poll = await Poll.findById(req.params.id).lean();
    if (!poll) return res.status(404).send('Not found');

    const votes = await Vote.find({ pollId: poll._id }).lean();
    const total = votes.length;
    const counts = new Map();
    for (const v of votes) counts.set(String(v.optionId), (counts.get(String(v.optionId)) || 0) + 1);

    const rows = (poll.options || []).slice(0, 4).map((opt, idx) => {
      const c = counts.get(String(opt._id)) || 0;
      const pct = total > 0 ? Math.round((c / total) * 100) : 0;
      const y = 260 + idx * 78;
      const barW = Math.max(18, Math.round((pct / 100) * 900));
      const colors = ['#FF5A00', '#FD4040', '#FF2F75', '#001A4D'];
      return `<text x="110" y="${y}" font-family="Arial, sans-serif" font-size="24" font-weight="bold" fill="#001A4D">${esc(opt.text.slice(0, 48))} (${pct}%)</text>
      <rect x="110" y="${y + 12}" width="900" height="18" rx="9" fill="#FFF2EB"/>
      <rect x="110" y="${y + 12}" width="${barW}" height="18" rx="9" fill="${colors[idx % colors.length]}"/>`;
    });

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#FFF2EB"/>
  <rect x="60" y="44" width="1080" height="542" rx="30" fill="#FFFFFF" stroke="#FFD5BF" stroke-width="3"/>
  <rect x="60" y="44" width="1080" height="14" rx="7" fill="#FF5A00"/>
  <text x="110" y="116" font-family="Arial, sans-serif" font-size="24" font-weight="bold" fill="#FF5A00">PUBLIC SAYS · LIVE POLL (${total} VOTES)</text>
  <text x="110" y="182" font-family="Arial, sans-serif" font-size="38" font-weight="bold" fill="#001A4D">${esc(poll.question.slice(0, 56))}</text>
  ${rows.join('\n  ')}
</svg>`;

    res.setHeader('Content-Type', 'image/svg+xml');
    res.send(svg);
  } catch (err) {
    next(err);
  }
});

// GET /api/share/og/article/:slug
router.get('/og/article/:slug', async (req, res, next) => {
  try {
    const article = await Article.findOne({ slug: req.params.slug })
      .populate('pollId', 'question')
      .lean();
    const clientUrl = getClientUrl();
    const targetUrl = `${clientUrl}/article/${req.params.slug}`;
    if (!article) {
      return res.redirect(targetUrl);
    }
    const base = getBaseOrigin(req);
    const title = article.pollId?.question || article.title;
    const description = article.excerpt || 'Vote and join the discussion on Public Says.';
    let imageUrl = article.featuredImage || '';
    if (imageUrl && imageUrl.startsWith('/')) imageUrl = `${base}${imageUrl}`;
    if (!imageUrl && article.pollId?._id) {
      imageUrl = `${base}/api/share/image/poll/${article.pollId._id}.svg`;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(renderOgHtml({ title, description, imageUrl, targetUrl }));
  } catch (err) {
    next(err);
  }
});

// GET /api/share/og/poll/:id
router.get('/og/poll/:id', async (req, res, next) => {
  try {
    const poll = await Poll.findById(req.params.id).lean();
    const article = await Article.findOne({ pollId: req.params.id, status: 'Published' })
      .select('slug featuredImage')
      .lean();
    const clientUrl = getClientUrl();
    const targetUrl = article
      ? `${clientUrl}/article/${article.slug}`
      : `${clientUrl}/embed/poll/${req.params.id}`;
    const base = getBaseOrigin(req);
    const imageUrl = `${base}/api/share/image/poll/${req.params.id}.svg`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(
      renderOgHtml({
        title: poll?.question || 'Public Says Poll',
        description: 'Vote now and see live community insights on Public Says.',
        imageUrl,
        targetUrl,
      })
    );
  } catch (err) {
    next(err);
  }
});

// GET /api/share/og/badge/:id
router.get('/og/badge/:id', (req, res) => {
  const clientUrl = getClientUrl();
  const base = getBaseOrigin(req);
  const title = String(req.query.title || 'Public Says Badge');
  const desc = String(req.query.desc || 'Achievement unlocked on Public Says');
  const qs = new URLSearchParams({
    title,
    desc,
    color: String(req.query.color || '#FF5A00'),
    user: String(req.query.user || 'Public Says Voter'),
  }).toString();
  const imageUrl = `${base}/api/share/image/badge/${encodeURIComponent(req.params.id)}.svg?${qs}`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(
    renderOgHtml({
      title: `${title} — Public Says Badge`,
      description: desc,
      imageUrl,
      targetUrl: `${clientUrl}/profile`,
    })
  );
});

export default router;

