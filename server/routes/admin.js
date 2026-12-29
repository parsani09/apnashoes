import { Router } from 'express';
import { Cart, Order, Product, Review, User } from '../models/index.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';
import { asyncRoute, httpError, slugify } from '../utils.js';
import { sendEmail } from '../services/email.js';

const router = Router();
router.use(requireAuth, requireAdmin);

function validateVariants(variants) {
  if (!Array.isArray(variants) || variants.length > 200) throw httpError(400, 'Variants must be an array with at most 200 entries.');
  const keys = new Set();
  for (const variant of variants) {
    if (typeof variant.color !== 'string' || !variant.color.trim() ||
        typeof variant.size !== 'string' || !variant.size.trim() ||
        !Number.isInteger(variant.stock) || variant.stock < 0) {
      throw httpError(400, 'Each variant needs a colour, size, and non-negative whole-number stock.');
    }
    const key = `${variant.color.trim().toLowerCase()}\u0000${variant.size.trim().toLowerCase()}`;
    if (keys.has(key)) throw httpError(400, 'A product cannot have duplicate size and colour variants.');
    keys.add(key);
  }
}

router.get('/overview', asyncRoute(async (_req, res) => {
  const [orders, products, customers, pendingOrders, lowStock, revenue, recentOrders] = await Promise.all([
    Order.countDocuments(), Product.countDocuments({ status: { $ne: 'archived' } }),
    User.countDocuments({ role: 'customer' }), Order.countDocuments({ orderStatus: { $in: ['placed', 'processing'] } }),
    Product.aggregate([{ $unwind: '$variants' }, { $match: { 'variants.stock': { $lte: 5 }, status: 'active' } }, { $count: 'count' }]),
    Order.aggregate([{ $match: { paymentStatus: 'paid' } }, { $group: { _id: null, total: { $sum: '$total' } } }]),
    Order.find().sort({ createdAt: -1 }).limit(8).populate('user', 'name email').lean()
  ]);
  res.json({
    stats: { orders, products, customers, pendingOrders, lowStock: lowStock[0]?.count || 0, revenue: revenue[0]?.total || 0 },
    recentOrders
  });
}));

router.get('/products', asyncRoute(async (_req, res) => {
  res.json({ products: await Product.find().sort({ updatedAt: -1 }).lean() });
}));

router.post('/products', asyncRoute(async (req, res) => {
  const input = req.body;
  for (const key of ['name', 'sku', 'category', 'description']) {
    if (typeof input[key] !== 'string' || !input[key].trim()) throw httpError(400, `${key} is required.`);
  }
  if (!Number.isFinite(input.price) || input.price < 0) throw httpError(400, 'Enter a valid product price.');
  if (input.salePrice != null && (!Number.isFinite(input.salePrice) || input.salePrice < 0 || input.salePrice >= input.price)) {
    throw httpError(400, 'Sale price must be lower than the regular price.');
  }
  validateVariants(input.variants);
  const product = await Product.create({ ...input, slug: slugify(input.slug || input.name) });
  res.status(201).json({ product });
}));

router.patch('/products/:id', asyncRoute(async (req, res) => {
  const allowed = ['name', 'sku', 'category', 'brand', 'description', 'price', 'salePrice', 'images', 'model3D', 'variants', 'featured', 'newArrival', 'status'];
  const changes = Object.fromEntries(Object.entries(req.body).filter(([key]) => allowed.includes(key)));
  if (changes.name) changes.slug = slugify(changes.name);
  if (!Object.keys(changes).length) throw httpError(400, 'No editable product fields supplied.');
  const current = await Product.findById(req.params.id);
  if (!current) throw httpError(404, 'Product not found.');
  const regularPrice = changes.price ?? current.price;
  const salePrice = Object.hasOwn(changes, 'salePrice') ? changes.salePrice : current.salePrice;
  if (changes.price != null && (!Number.isFinite(changes.price) || changes.price < 0)) throw httpError(400, 'Enter a valid price.');
  if (salePrice != null && (!Number.isFinite(salePrice) || salePrice < 0 || salePrice >= regularPrice)) {
    throw httpError(400, 'Sale price must be lower than the regular price.');
  }
  if (changes.variants) validateVariants(changes.variants);
  const product = await Product.findByIdAndUpdate(current._id, changes, { new: true, runValidators: true });
  res.json({ product });
}));

router.delete('/products/:id', asyncRoute(async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (!product) throw httpError(404, 'Product not found.');
  const hasOrders = await Order.exists({ 'items.product': product._id });
  if (hasOrders) {
    product.status = 'archived';
    await product.save();
  } else {
    await Promise.all([Product.deleteOne({ _id: product._id }), Cart.updateMany({}, { $pull: { items: { product: product._id } } })]);
  }
  res.json({ archived: Boolean(hasOrders), message: hasOrders ? 'Product archived to preserve order history.' : 'Product deleted.' });
}));

router.get('/orders', asyncRoute(async (req, res) => {
  const filter = {};
  if (req.query.status) filter.orderStatus = String(req.query.status);
  const orders = await Order.find(filter).sort({ createdAt: -1 }).limit(200).populate('user', 'name email').lean();
  res.json({ orders });
}));

router.patch('/orders/:id', asyncRoute(async (req, res) => {
  const allowed = ['processing', 'shipped', 'out_for_delivery', 'delivered', 'cancelled'];
  if (!allowed.includes(req.body.orderStatus)) throw httpError(400, 'Order status is invalid.');
  const order = await Order.findById(req.params.id);
  if (!order) throw httpError(404, 'Order not found.');
  if (order.orderStatus === 'cancelled' || order.orderStatus === 'delivered') throw httpError(409, 'This order can no longer be changed.');
  if (req.body.orderStatus === 'cancelled' && order.paymentStatus === 'paid') {
    throw httpError(409, 'This paid order requires a refund workflow before it can be cancelled.');
  }
  if (req.body.orderStatus === 'cancelled') {
    const cancelled = await Order.findOneAndUpdate(
      { _id: order._id, orderStatus: order.orderStatus, paymentStatus: { $ne: 'paid' } },
      { $set: { orderStatus: 'cancelled', trackingNumber: typeof req.body.trackingNumber === 'string' ? req.body.trackingNumber.trim().slice(0, 100) : order.trackingNumber } },
      { new: true }
    );
    if (!cancelled) throw httpError(409, 'This order changed and can no longer be cancelled.');
    for (const item of order.items) {
      await Product.updateOne(
        { _id: item.product, 'variants.size': item.size, 'variants.color': item.color },
        { $inc: { 'variants.$.stock': item.quantity } }
      );
    }
    order.orderStatus = cancelled.orderStatus;
    order.trackingNumber = cancelled.trackingNumber;
  } else {
    order.orderStatus = req.body.orderStatus;
    if (typeof req.body.trackingNumber === 'string') order.trackingNumber = req.body.trackingNumber.trim().slice(0, 100);
    await order.save();
  }
  const customer = await User.findById(order.user).select('email');
  if (customer) await sendEmail({
    to: customer.email,
    subject: `APNASHOES order ${order.orderNumber} update`,
    title: `Order ${order.orderStatus.replaceAll('_', ' ')}.`,
    message: `Your order status is now ${order.orderStatus.replaceAll('_', ' ')}.${order.trackingNumber ? ` Tracking number: ${order.trackingNumber}.` : ''}`,
    details: order.orderNumber
  });
  res.json({ order });
}));

router.get('/customers', asyncRoute(async (_req, res) => {
  const customers = await User.find({ role: 'customer' }).select('name email status createdAt').sort({ createdAt: -1 }).limit(300).lean();
  res.json({ customers });
}));

router.get('/reviews', asyncRoute(async (_req, res) => {
  res.json({ reviews: await Review.find().populate('user', 'name').populate('product', 'name').sort({ createdAt: -1 }).limit(200).lean() });
}));

export default router;
