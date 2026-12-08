import express from 'express';
import Category from '../models/Category.js';
import Article from '../models/Article.js';
import { generateUniqueSlug } from '../utils/slugify.js';
import { parsePagination, paginatedResponse } from '../utils/paginate.js';

const router = express.Router();

// GET /api/categories - List all categories ordered by priority (optional pagination & search)
router.get('/', async (req, res, next) => {
  try {
    const { search, activeOnly } = req.query;
    const filter = {};
    if (activeOnly === 'true') filter.isActive = true;
    if (search && search.trim()) {
      const regex = new RegExp(search.trim(), 'i');
      filter.$or = [{ name: regex }, { description: regex }];
    }

    const pagination = parsePagination(req.query);
    const total = await Category.countDocuments(filter);

    let query = Category.find(filter).sort({ order: 1, createdAt: 1 });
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

    if (pagination) {
      return res.json(paginatedResponse(result, total, pagination));
    }
    res.json(result);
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
router.post('/', async (req, res, next) => {
  try {
    const { name, description = '', icon = '', isActive = true } = req.body;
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
      icon: String(icon || '').trim(),
      order: nextOrder,
      isActive: Boolean(isActive),
    });

    res.status(201).json({ ...category.toObject(), articleCount: 0 });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/categories/reorder - Update display priority order
router.patch('/reorder', async (req, res, next) => {
  try {
    const { orderedIds } = req.body;
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
      return res.status(400).json({ error: 'orderedIds array is required' });
    }

    const ops = orderedIds.map((id, index) => ({
      updateOne: {
        filter: { _id: id },
        update: { $set: { order: index } },
      },
    }));

    await Category.bulkWrite(ops);
    const updated = await Category.find().sort({ order: 1, createdAt: 1 }).lean();
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// PUT /api/categories/:id - Update category
router.put('/:id', async (req, res, next) => {
  try {
    const { name, description, icon, isActive } = req.body;
    const category = await Category.findById(req.params.id);
    if (!category) {
      return res.status(404).json({ error: 'Category not found' });
    }

    if (name !== undefined) {
      if (!name.trim()) {
        return res.status(400).json({ error: 'Category name cannot be empty' });
      }
      if (name.trim() !== category.name) {
        category.slug = await generateUniqueSlug(Category, name, category._id);
      }
      category.name = name.trim();
    }
    if (description !== undefined) category.description = String(description).trim();
    if (icon !== undefined) category.icon = String(icon || '').trim();
    if (isActive !== undefined) category.isActive = Boolean(isActive);

    await category.save();
    const articleCount = await Article.countDocuments({ categoryId: category._id });
    res.json({ ...category.toObject(), articleCount });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/categories/:id - Delete category
router.delete('/:id', async (req, res, next) => {
  try {
    const category = await Category.findById(req.params.id);
    if (!category) {
      return res.status(404).json({ error: 'Category not found' });
    }

    const articleCount = await Article.countDocuments({ categoryId: category._id });
    if (articleCount > 0 && req.query.force !== 'true') {
      return res.status(409).json({
        error: `This category has ${articleCount} linked article(s). Reassign them or confirm deletion.`,
        articleCount,
      });
    }

    await category.deleteOne();
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

export default router;

