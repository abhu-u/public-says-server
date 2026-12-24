import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import Article from '../models/Article.js';
import Event from '../models/Event.js';
import Sponsorship from '../models/Sponsorship.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.resolve(__dirname, '../../uploads');

const APPLY = process.argv.includes('--apply');
const s3Bucket = (process.env.AWS_S3_BUCKET || '').trim();
const s3Region = (process.env.AWS_REGION || '').trim();
const s3Prefix = (process.env.AWS_S3_PREFIX || 'uploads').replace(/^\/+|\/+$/g, '');
const cdnBaseUrl = (process.env.AWS_CDN_URL || '').trim().replace(/\/+$/, '');
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/public-says-v2';

if (!s3Bucket || !s3Region) {
  console.error('Missing AWS_S3_BUCKET or AWS_REGION in environment.');
  process.exit(1);
}

const s3Client = new S3Client({
  region: s3Region,
  ...(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
    ? {
        credentials: {
          accessKeyId: process.env.AWS_ACCESS_KEY_ID,
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
        },
      }
    : {}),
});

function buildPublicUrl(key) {
  return cdnBaseUrl
    ? `${cdnBaseUrl}/${key}`
    : `https://${s3Bucket}.s3.${s3Region}.amazonaws.com/${key}`;
}

async function uploadLocalFileAsWebp(filename) {
  const fullPath = path.join(uploadsDir, filename);
  const raw = await fs.promises.readFile(fullPath);
  const ext = path.extname(filename).toLowerCase();
  const isGif = ext === '.gif';

  let body = raw;
  let contentType = isGif ? 'image/gif' : 'image/webp';
  let targetFilename = filename;

  if (!isGif) {
    body = await sharp(raw)
      .rotate()
      .resize({ width: 1400, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
    targetFilename = `${path.basename(filename, ext)}.webp`;
  }

  const key = `${s3Prefix}/${targetFilename}`;
  if (APPLY) {
    await s3Client.send(
      new PutObjectCommand({
        Bucket: s3Bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      })
    );
  }
  return { key, url: buildPublicUrl(key), rawBytes: raw.length, newBytes: body.length };
}

function rewriteUrl(url, urlMap) {
  if (!url || typeof url !== 'string') return url;
  const match = url.match(/\/uploads\/([^/?#]+)/i);
  if (!match) return url;
  const filename = decodeURIComponent(match[1]);
  return urlMap.get(filename) || url;
}

async function run() {
  console.log(APPLY ? 'Running in APPLY mode (uploading + updating DB)...' : 'Running in DRY-RUN mode (pass --apply to commit)...');
  await mongoose.connect(MONGO_URI);

  const files = fs.existsSync(uploadsDir)
    ? (await fs.promises.readdir(uploadsDir)).filter((f) => /\.(jpe?g|png|webp|gif)$/i.test(f))
    : [];

  const urlMap = new Map();
  let totalRaw = 0;
  let totalNew = 0;

  for (const filename of files) {
    const res = await uploadLocalFileAsWebp(filename);
    urlMap.set(filename, res.url);
    totalRaw += res.rawBytes;
    totalNew += res.newBytes;
    console.log(
      `${APPLY ? 'Uploaded' : 'Would upload'} ${filename} -> ${res.key} (${Math.round(res.rawBytes / 1024)}KB -> ${Math.round(res.newBytes / 1024)}KB)`
    );
  }

  // Rewrite matching /uploads/<filename> URLs in Articles, Events, and Sponsorships
  const articles = await Article.find().lean();
  let articleUpdates = 0;
  for (const art of articles) {
    const patch = {};
    const f = rewriteUrl(art.featuredImage, urlMap);
    const h = rewriteUrl(art.heroImage, urlMap);
    const s = rewriteUrl(art.shareImage, urlMap);
    const g = Array.isArray(art.galleryImages) ? art.galleryImages.map((u) => rewriteUrl(u, urlMap)) : [];
    if (f !== art.featuredImage) patch.featuredImage = f;
    if (h !== art.heroImage) patch.heroImage = h;
    if (s !== art.shareImage) patch.shareImage = s;
    if (JSON.stringify(g) !== JSON.stringify(art.galleryImages || [])) patch.galleryImages = g;
    if (Object.keys(patch).length > 0) {
      articleUpdates += 1;
      if (APPLY) await Article.updateOne({ _id: art._id }, { $set: patch });
    }
  }

  const events = await Event.find().lean();
  let eventUpdates = 0;
  for (const ev of events) {
    const h = rewriteUrl(ev.heroImage, urlMap);
    if (h !== ev.heroImage) {
      eventUpdates += 1;
      if (APPLY) await Event.updateOne({ _id: ev._id }, { $set: { heroImage: h } });
    }
  }

  const sponsorships = await Sponsorship.find().lean();
  let sponsorUpdates = 0;
  for (const sp of sponsorships) {
    const logo = rewriteUrl(sp.logoUrl, urlMap);
    if (logo !== sp.logoUrl) {
      sponsorUpdates += 1;
      if (APPLY) await Sponsorship.updateOne({ _id: sp._id }, { $set: { logoUrl: logo } });
    }
  }

  console.log(
    `\nSummary: ${files.length} files (${Math.round(totalRaw / 1024)}KB -> ${Math.round(totalNew / 1024)}KB), ` +
      `${articleUpdates} articles, ${eventUpdates} events, ${sponsorUpdates} sponsorships ${APPLY ? 'updated' : 'would update'}.`
  );
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
