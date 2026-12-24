import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import sharp from 'sharp';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { requireAdmin } from '../utils/adminAuth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.resolve(__dirname, '../../uploads');

if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const s3Bucket = (process.env.AWS_S3_BUCKET || '').trim();
const s3Region = (process.env.AWS_REGION || '').trim();
const s3Prefix = (process.env.AWS_S3_PREFIX || 'uploads').replace(/^\/+|\/+$/g, '');
const cdnBaseUrl = (process.env.AWS_CDN_URL || '').trim().replace(/\/+$/, '');
const isS3Configured = Boolean(s3Bucket && s3Region);

const s3Client = isS3Configured
  ? new S3Client({
      region: s3Region,
      ...(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
        ? {
            credentials: {
              accessKeyId: process.env.AWS_ACCESS_KEY_ID,
              secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
            },
          }
        : {}),
    })
  : null;

const MAX_IMAGE_WIDTH = 1400;
const WEBP_QUALITY = 82;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPEG, PNG, WebP, or GIF images are allowed'));
    }
  },
});

async function optimizeImageBuffer(file) {
  // Keep animated/raw GIFs intact to avoid losing animation
  if (file.mimetype === 'image/gif') {
    return {
      buffer: file.buffer,
      contentType: 'image/gif',
      ext: '.gif',
    };
  }
  try {
    const webpBuffer = await sharp(file.buffer)
      .rotate() // Respect EXIF orientation
      .resize({ width: MAX_IMAGE_WIDTH, withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer();
    return {
      buffer: webpBuffer,
      contentType: 'image/webp',
      ext: '.webp',
    };
  } catch {
    // Graceful fallback to original buffer if optimization fails
    const ext = path.extname(file.originalname || '').toLowerCase() || '.png';
    return {
      buffer: file.buffer,
      contentType: file.mimetype || 'application/octet-stream',
      ext,
    };
  }
}

const router = express.Router();

router.post('/', requireAdmin, upload.single('image'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No image file provided' });
    }

    const optimized = await optimizeImageBuffer(req.file);
    const filename = `${Date.now()}-${Math.round(Math.random() * 1e6)}${optimized.ext}`;

    if (isS3Configured && s3Client) {
      const key = `${s3Prefix}/${filename}`;
      await s3Client.send(
        new PutObjectCommand({
          Bucket: s3Bucket,
          Key: key,
          Body: optimized.buffer,
          ContentType: optimized.contentType,
          CacheControl: 'public, max-age=31536000, immutable',
        })
      );
      const publicUrl = cdnBaseUrl
        ? `${cdnBaseUrl}/${key}`
        : `https://${s3Bucket}.s3.${s3Region}.amazonaws.com/${key}`;
      return res.status(201).json({
        url: publicUrl,
        filename,
        storage: 's3',
        size: optimized.buffer.length,
      });
    }

    // Local disk fallback when S3 env vars are not configured
    const destPath = path.join(uploadsDir, filename);
    await fs.promises.writeFile(destPath, optimized.buffer);

    const proto = String(req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
    const host = String(req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
    const origin = process.env.API_PUBLIC_URL
      ? process.env.API_PUBLIC_URL.replace(/\/+$/, '')
      : host
        ? `${proto}://${host}`
        : '';

    return res.status(201).json({
      url: `${origin}/uploads/${filename}`,
      filename,
      storage: 'local',
      size: optimized.buffer.length,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
