import express from 'express';
import Category from '../models/Category.js';
import Article from '../models/Article.js';
import { generateUniqueSlug } from '../utils/slugify.js';
import { parsePagination, paginatedResponse } from '../utils/paginate.js';
import { requireAdmin } from '../utils/adminAuth.js';
import {
  buildCacheKey,
  getCachedResponse,
  invalidatePublicCache,
  setCachedResponse,
} from '../utils/responseCache.js';

const router = express.Router();

async function ensureHomeCategory() {
  const existing = await Category.findOne({ $or: [{ isSystem: true }, { slug: 'home' }] }).lean();
  if (existing) {
    if (!existing.isSystem) {
      await Category.updateOne({ _id: existing._id }, { $set: { isSystem: true } });
    }
    return;
  }
  const firstCat = await Category.findOne().sort({ order: 1 }).lean();
  const initialOrder = firstCat ? firstCat.order - 1 : 0;
  try {
    await Category.create({
      name: 'Home',
      slug: 'home',
      description: 'Main homepage navigation link',
      order: initialOrder,
      isActive: true,
      isSystem: true,
    });
  } catch (err) {
    if (err.code !== 11000) throw err;
  }
}

// GET /api/categories - List all categories ordered by priority (optional pagination & search)
router.get('/', async (req, res, next) => {
  try {
    const canCache = !req.headers['x-admin-authorization'];
    const cacheKey = canCache ? buildCacheKey('categories:', req.query) : null;
    if (cacheKey) {
      const hit = getCachedResponse(cacheKey);
      if (hit) {
        res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
        return res.json(hit);
      }
    }
    await ensureHomeCategory();
    const { search, activeOnly, excludeSystem } = req.query;
    const filter = {};
    if (activeOnly === 'true') filter.isActive = true;
    if (excludeSystem === 'true') {
      filter.isSystem = { $ne: true };
      filter.slug = { $ne: 'home' };
    }
    if (search && search.trim()) {
      const regex = new RegExp(search.trim(), 'i');
      filter.$or = [{ name: regex }, { description: regex }];
    }

    const pagination = parsePagination(req.query);
    const total = await Category.countDocuments(filter);

    let query = Category.find(filter).sort({ isSystem: -1, order: 1, createdAt: 1 });
    if (pagination) {
      query = query.skip(pagination.skip).limit(pagination.limit);
    }

    const categories = await query.lean();
    const catIds = categories.map((c) => c._id);
    const counts = await Article.aggregate([
      { $match: { categoryId: { $in: catIds } } },
      { $group: { _id: '$categoryId', count: { $sum: 1 } } },
    ]);
    const countMap = new Map(counts.map((c) => [String(c._id), c.count]));

    const result = categories.map((cat) => ({
      ...cat,
      articleCount: countMap.get(String(cat._id)) || 0,
    }));

    const payload = pagination ? paginatedResponse(result, total, pagination) : result;
    if (cacheKey) {
      res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
      setCachedResponse(cacheKey, payload, 60_000);
    }
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

// GET /api/categories/by-slug/:slug - Get single category by slug (for public category pages)
router.get('/by-slug/:slug', async (req, res, next) => {
  try {
    const category = await Category.findOne({ slug: req.params.slug }).lean();
    if (!category) {
      return res.status(404).json({ error: 'Category not found' });
    }
    const articleCount = await Article.countDocuments({
      categoryId: category._id,
      status: 'Published',
    });
    res.json({ ...category, articleCount });
  } catch (err) {
    next(err);
  }
});

// POST /api/categories - Create a category
router.post('/', requireAdmin, async (req, res, next) => {
  try {
    const { name, description = '', isActive = true } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Category name is required' });
    }

    const lastCat = await Category.findOne().sort({ order: -1 }).lean();
    const nextOrder = lastCat ? lastCat.order + 1 : 0;
    const slug = await generateUniqueSlug(Category, name);

    const category = await Category.create({
      name: name.trim(),
      slug,
      description: description.trim(),
      order: nextOrder,
      isActive: Boolean(isActive),
    });

    invalidatePublicCache('categories:');
    invalidatePublicCache('site-config:');
    res.status(201).json({ ...category.toObject(), articleCount: 0 });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/categories/reorder - Update display priority order
router.patch('/reorder', requireAdmin, async (req, res, next) => {
  try {
    const { orderedIds } = req.body;
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
      return res.status(400).json({ error: 'orderedIds array is required' });
    }

    const homeCat = await Category.findOne({ $or: [{ isSystem: true }, { slug: 'home' }] }).lean();
    const homeIdStr = homeCat ? String(homeCat._id) : null;
    const nonHomeIds = orderedIds.filter((id) => String(id) !== homeIdStr);
    const finalIds = homeIdStr ? [homeIdStr, ...nonHomeIds] : orderedIds;

    const ops = finalIds.map((id, index) => ({
      updateOne: {
        filter: { _id: id },
        update: { $set: { order: index } },
      },
    }));

    await Category.bulkWrite(ops);
    const updated = await Category.find().sort({ isSystem: -1, order: 1, createdAt: 1 }).lean();
    invalidatePublicCache('categories:');
    invalidatePublicCache('site-config:');
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// PUT /api/categories/:id - Update category
router.put('/:id', requireAdmin, async (req, res, next) => {
  try {
    const { name, description, isActive } = req.body;
    const category = await Category.findById(req.params.id);
    if (!category) {
      return res.status(404).json({ error: 'Category not found' });
    }

    if (name !== undefined) {
      if (!name.trim()) {
        return res.status(400).json({ error: 'Category name cannot be empty' });
      }
      if (!category.isSystem && category.slug !== 'home' && name.trim() !== category.name) {
        category.slug = await generateUniqueSlug(Category, name, category._id);
      }
      category.name = name.trim();
    }
    if (description !== undefined) category.description = String(description).trim();
    if (isActive !== undefined) category.isActive = Boolean(isActive);

    await category.save();
    const articleCount = await Article.countDocuments({ categoryId: category._id });
    invalidatePublicCache('categories:');
    invalidatePublicCache('site-config:');
    res.json({ ...category.toObject(), articleCount });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/categories/:id - Delete category
router.delete('/:id', requireAdmin, async (req, res, next) => {
  try {
    const category = await Category.findById(req.params.id);
    if (!category) {
      return res.status(404).json({ error: 'Category not found' });
    }
    if (category.isSystem || category.slug === 'home') {
      return res.status(403).json({
        error: 'The Home navigation item cannot be deleted. You can hide it from the navigation bar instead.',
      });
    }

    const articleCount = await Article.countDocuments({ categoryId: category._id });
    if (articleCount > 0 && req.query.force !== 'true') {
      return res.status(409).json({
        error: `This category has ${articleCount} linked article(s). Reassign them or confirm deletion.`,
        articleCount,
      });
    }

    await category.deleteOne();
    invalidatePublicCache('categories:');
    invalidatePublicCache('site-config:');
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

export default router;

