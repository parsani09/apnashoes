import { Router } from 'express';
import { Newsletter } from '../models/index.js';
import { asyncRoute, httpError } from '../utils.js';

const router = Router();

router.get('/checkout-options', (_req, res) => {
  res.json({
    cashOnDelivery: process.env.COD_ENABLED === 'true',
    razorpay: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET)
  });
});

router.post('/newsletter', asyncRoute(async (req, res) => {
  const email = typeof req.body.email === 'string' ? req.body.email.toLowerCase().trim() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw httpError(400, 'Enter a valid email address.');
  await Newsletter.updateOne({ email }, { $setOnInsert: { email } }, { upsert: true });
  res.status(201).json({ message: 'You’re on the list. Watch for the next drop.' });
}));

export default router;
