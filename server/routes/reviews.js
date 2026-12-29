import { Router } from 'express';
import { Order, Product, Review } from '../models/index.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncRoute, httpError } from '../utils.js';

const router = Router();
router.post('/:productId', requireAuth, asyncRoute(async (req, res) => {
  const rating = Number(req.body.rating);
  const comment = typeof req.body.comment === 'string' ? req.body.comment.trim() : '';
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw httpError(400, 'Choose a rating from 1 to 5.');
  if (!comment || comment.length > 2000) throw httpError(400, 'Write a review between 1 and 2,000 characters.');
  const product = await Product.findOne({ _id: req.params.productId, status: 'active' });
  if (!product) throw httpError(404, 'Product not found.');
  const verifiedPurchase = await Order.exists({
    user: req.user.id,
    orderStatus: 'delivered',
    paymentStatus: { $in: ['paid', 'pending'] },
    'items.product': product._id
  });
  const review = await Review.create({ user: req.user.id, product: product._id, rating, comment, verifiedPurchase: Boolean(verifiedPurchase) });
  const [aggregate] = await Review.aggregate([
    { $match: { product: product._id } },
    { $group: { _id: '$product', count: { $sum: 1 }, average: { $avg: '$rating' } } }
  ]);
  product.ratingCount = aggregate.count;
  product.ratingAverage = aggregate.average;
  await product.save();
  res.status(201).json({ review });
}));

export default router;
