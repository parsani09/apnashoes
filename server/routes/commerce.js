import { Router } from 'express';
import crypto from 'node:crypto';
import { Cart, Order, Product, User } from '../models/index.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncRoute, effectivePrice, httpError } from '../utils.js';
import { sendEmail } from '../services/email.js';

const router = Router();

router.use(requireAuth);

router.get('/cart', asyncRoute(async (req, res) => {
  const cart = await Cart.findOne({ user: req.user.id }).populate('items.product');
  if (!cart) return res.json({ items: [], subtotal: 0 });
  const items = cart.items.filter(item => item.product?.status === 'active').map(item => ({
    product: {
      id: item.product.id, name: item.product.name, slug: item.product.slug,
      image: item.product.images[0] || '', price: effectivePrice(item.product),
      stock: item.product.variants.find(variant => variant.size === item.size && variant.color === item.color)?.stock || 0
    },
    size: item.size, color: item.color, quantity: item.quantity
  }));
  res.json({ items, subtotal: items.reduce((sum, item) => sum + item.product.price * item.quantity, 0) });
}));

router.put('/cart', asyncRoute(async (req, res) => {
  if (!Array.isArray(req.body.items) || req.body.items.length > 30) throw httpError(400, 'Cart items are invalid.');
  const items = [];
  for (const item of req.body.items) {
    const quantity = Number(item.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) throw httpError(400, 'Choose a quantity between 1 and 20.');
    const product = await Product.findOne({ _id: item.productId, status: 'active' });
    if (!product) throw httpError(400, 'A product in your cart is no longer available.');
    const variant = product.variants.find(entry => entry.size === String(item.size) && entry.color === String(item.color));
    if (!variant || variant.stock < quantity) throw httpError(409, `${product.name} is not available in that size and colour.`);
    items.push({ product: product.id, size: variant.size, color: variant.color, quantity });
  }
  const cart = await Cart.findOneAndUpdate({ user: req.user.id }, { $set: { items } }, { upsert: true, new: true });
  res.json({ items: cart.items, message: 'Cart updated.' });
}));

router.get('/orders', asyncRoute(async (req, res) => {
  const orders = await Order.find({ user: req.user.id }).sort({ createdAt: -1 }).lean();
  res.json({ orders });
}));

router.get('/wishlist', asyncRoute(async (req, res) => {
  const user = await User.findById(req.user.id).populate({
    path: 'wishlist',
    match: { status: 'active' }
  });
  res.json({ products: user.wishlist });
}));

router.post('/orders', asyncRoute(async (req, res) => {
  const { address, paymentMethod } = req.body;
  if (!['cod', 'razorpay'].includes(paymentMethod)) throw httpError(400, 'Choose a supported payment method.');
  if (paymentMethod === 'cod' && process.env.COD_ENABLED !== 'true') throw httpError(503, 'Cash on delivery is not currently available.');
  if (paymentMethod === 'razorpay' && (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET)) {
    throw httpError(503, 'Online payment is not configured yet.');
  }
  const requiredAddress = ['name', 'phone', 'line1', 'city', 'state', 'postalCode', 'country'];
  if (!address || requiredAddress.some(key => typeof address[key] !== 'string' || !address[key].trim())) {
    throw httpError(400, 'Complete all required delivery address fields.');
  }
  const cart = await Cart.findOne({ user: req.user.id }).populate('items.product');
  if (!cart?.items.length) throw httpError(400, 'Your cart is empty.');

  const orderItems = [];
  let subtotal = 0;
  const reservations = [];
  let createdOrder;
  try {
    for (const item of cart.items) {
      const product = item.product;
      if (!product || product.status !== 'active') throw httpError(409, 'A product in your cart is no longer available.');
      const price = effectivePrice(product);
      const variant = product.variants.find(entry => entry.size === item.size && entry.color === item.color);
      if (!variant) throw httpError(409, `${product.name} is no longer available in your selected variant.`);
      const reservation = await Product.updateOne({
        _id: product.id, status: 'active',
        variants: { $elemMatch: { size: item.size, color: item.color, stock: { $gte: item.quantity } } }
      }, { $inc: { 'variants.$.stock': -item.quantity } });
      if (!reservation.modifiedCount) throw httpError(409, `${product.name} just sold out in your selected variant.`);
      reservations.push({ productId: product.id, size: item.size, color: item.color, quantity: item.quantity });
      subtotal += price * item.quantity;
      orderItems.push({
        product: product.id, name: product.name, image: product.images[0] || '',
        size: item.size, color: item.color, quantity: item.quantity, unitPrice: price
      });
    }
    const deliveryFee = subtotal >= 150 ? 0 : 12;
    const order = createdOrder = await Order.create({
      orderNumber: `AP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      user: req.user.id, items: orderItems, shippingAddress: address,
      subtotal, deliveryFee, total: subtotal + deliveryFee,
      paymentMethod, paymentStatus: 'pending', orderStatus: 'placed'
    });

    if (paymentMethod === 'razorpay') {
      const Razorpay = (await import('razorpay')).default;
      const razorpay = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
      const paymentOrder = await razorpay.orders.create({
        amount: Math.round(order.total * 100), currency: 'INR', receipt: order.orderNumber
      });
      order.paymentReference = paymentOrder.id;
      await order.save();
      await Cart.updateOne({ user: req.user.id }, { $set: { items: [] } });
      await sendEmail({
        to: req.user.email,
        subject: `APNASHOES order ${order.orderNumber}`,
        title: 'Your order is in.',
        message: 'Complete payment to confirm your order.',
        details: `${order.orderNumber} · ${orderItems.map(item => `${item.name} × ${item.quantity}`).join(', ')} · ${new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(order.total)}`
      });
      if (process.env.ADMIN_EMAIL) await sendEmail({
        to: process.env.ADMIN_EMAIL,
        subject: `New APNASHOES order ${order.orderNumber}`,
        title: 'A new order is waiting.',
        message: `Payment is pending for ${req.user.name}'s order.`,
        details: `${order.orderNumber} · ${new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(order.total)}`
      });
      return res.status(201).json({
        order: { id: order.id, orderNumber: order.orderNumber, total: order.total, paymentStatus: order.paymentStatus },
        payment: { orderId: paymentOrder.id, keyId: process.env.RAZORPAY_KEY_ID, amount: paymentOrder.amount, currency: paymentOrder.currency }
      });
    }
    await Cart.updateOne({ user: req.user.id }, { $set: { items: [] } });
    await sendEmail({
      to: req.user.email,
      subject: `APNASHOES order ${order.orderNumber}`,
      title: 'Your order is in.',
      message: 'Your order has been placed. Payment is due on delivery.',
      details: `${order.orderNumber} · ${orderItems.map(item => `${item.name} × ${item.quantity}`).join(', ')} · ${new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(order.total)}`
    });
    if (process.env.ADMIN_EMAIL) await sendEmail({
      to: process.env.ADMIN_EMAIL,
      subject: `New APNASHOES order ${order.orderNumber}`,
      title: 'A new order is waiting.',
      message: `Payment is due on delivery for ${req.user.name}'s order.`,
      details: `${order.orderNumber} · ${new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(order.total)}`
    });
    res.status(201).json({ order: { id: order.id, orderNumber: order.orderNumber, total: order.total, paymentStatus: order.paymentStatus } });
  } catch (error) {
    if (createdOrder) {
      createdOrder.orderStatus = 'cancelled';
      createdOrder.paymentStatus = 'failed';
      await createdOrder.save();
    }
    await Promise.all(reservations.map(item => Product.updateOne(
      { _id: item.productId, 'variants.size': item.size, 'variants.color': item.color },
      { $inc: { 'variants.$.stock': item.quantity } }
    )));
    throw error;
  }
}));

router.post('/orders/:id/verify-payment', asyncRoute(async (req, res) => {
  const { razorpay_order_id: paymentId, razorpay_payment_id: transactionId, razorpay_signature: signature } = req.body;
  const order = await Order.findOne({ _id: req.params.id, user: req.user.id, paymentMethod: 'razorpay' });
  if (!order || !order.paymentReference || order.paymentStatus === 'paid') throw httpError(404, 'Payment order not found.');
  const expected = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${paymentId}|${transactionId}`).digest('hex');
  const expectedBuffer = Buffer.from(expected);
  const signatureBuffer = Buffer.from(typeof signature === 'string' ? signature : '');
  if (paymentId !== order.paymentReference || expectedBuffer.length !== signatureBuffer.length ||
      !crypto.timingSafeEqual(expectedBuffer, signatureBuffer)) {
    throw httpError(400, 'Payment verification failed.');
  }
  if (order.orderStatus === 'cancelled') throw httpError(409, 'This order has already been cancelled.');
  order.paymentStatus = 'paid';
  order.paymentReference = transactionId;
  await order.save();
  await sendEmail({
    to: req.user.email,
    subject: `Payment confirmed — ${order.orderNumber}`,
    title: 'Payment confirmed.',
    message: 'Your APNASHOES order is now confirmed and will be prepared shortly.',
    details: `${order.orderNumber} · ${new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(order.total)}`
  });
  res.json({ message: 'Payment verified.', order });
}));

router.post('/orders/:id/cancel-payment', asyncRoute(async (req, res) => {
  const order = await Order.findOneAndUpdate(
    { _id: req.params.id, user: req.user.id, paymentMethod: 'razorpay', paymentStatus: 'pending', orderStatus: 'placed' },
    { $set: { orderStatus: 'cancelled', paymentStatus: 'failed' } },
    { new: true }
  );
  if (!order) throw httpError(409, 'This order cannot be cancelled.');
  await Promise.all(order.items.map(item => Product.updateOne(
    { _id: item.product, 'variants.size': item.size, 'variants.color': item.color },
    { $inc: { 'variants.$.stock': item.quantity } }
  )));
  res.json({ message: 'Unpaid order cancelled and stock released.' });
}));

router.post('/wishlist/:productId', asyncRoute(async (req, res) => {
  const product = await Product.findOne({ _id: req.params.productId, status: 'active' });
  if (!product) throw httpError(404, 'Product not found.');
  const user = await User.findById(req.user.id);
  const exists = user.wishlist.some(id => id.equals(product._id));
  user.wishlist = exists ? user.wishlist.filter(id => !id.equals(product._id)) : [...user.wishlist, product._id];
  await user.save();
  res.json({ saved: !exists });
}));

export default router;
