import { Router } from 'express';
import { Product, Review } from '../models/index.js';
import { asyncRoute, httpError } from '../utils.js';

const router = Router();

router.get('/', asyncRoute(async (req, res) => {
  const query = { status: 'active' };
  if (req.query.category) query.category = String(req.query.category).slice(0, 80);
  if (req.query.featured === 'true') query.featured = true;
  if (req.query.newArrival === 'true') query.newArrival = true;
  if (req.query.q) query.$text = { $search: String(req.query.q).slice(0, 100) };
  if (req.query.minPrice || req.query.maxPrice) {
    query.price = {};
    if (Number.isFinite(Number(req.query.minPrice))) query.price.$gte = Number(req.query.minPrice);
    if (Number.isFinite(Number(req.query.maxPrice))) query.price.$lte = Number(req.query.maxPrice);
  }
  const sortMap = { newest: { createdAt: -1 }, price_low: { price: 1 }, price_high: { price: -1 }, popularity: { ratingCount: -1 } };
  const page = Math.max(1, Math.min(1000, Number.parseInt(req.query.page, 10) || 1));
  const limit = Math.max(1, Math.min(48, Number.parseInt(req.query.limit, 10) || 12));
  const [products, total] = await Promise.all([
    Product.find(query).sort(sortMap[req.query.sort] || { featured: -1, createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Product.countDocuments(query)
  ]);
  res.json({ products, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
}));

router.get('/:slug', asyncRoute(async (req, res) => {
  const product = await Product.findOne({ slug: req.params.slug, status: 'active' }).lean();
  if (!product) throw httpError(404, 'Product not found.');
  const reviews = await Review.find({ product: product._id }).populate('user', 'name').sort({ createdAt: -1 }).limit(20).lean();
  res.json({ product, reviews });
}));

export default router;
