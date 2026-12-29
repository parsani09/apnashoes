import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { User } from '../models/index.js';
import { cookieOptions, requireAuth } from '../middleware/auth.js';
import { asyncRoute, httpError } from '../utils.js';
import { sendEmail } from '../services/email.js';

const router = Router();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

router.post('/register', asyncRoute(async (req, res) => {
  const { name, email, password, phone } = req.body;
  if (typeof name !== 'string' || name.trim().length < 2 || name.length > 100) {
    throw httpError(400, 'Enter your name (at least 2 characters).');
  }
  if (typeof email !== 'string' || !emailPattern.test(email)) throw httpError(400, 'Enter a valid email address.');
  if (typeof password !== 'string' || password.length < 10 || password.length > 128) {
    throw httpError(400, 'Password must be between 10 and 128 characters.');
  }
  const normalizedEmail = email.toLowerCase().trim();
  if (await User.exists({ email: normalizedEmail })) throw httpError(409, 'An account with this email already exists.');
  const user = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    phone: typeof phone === 'string' ? phone.trim().slice(0, 30) : '',
    passwordHash: await bcrypt.hash(password, 12)
  });
  await sendEmail({
    to: user.email,
    subject: 'Welcome to APNASHOES',
    title: 'Welcome to your world.',
    message: `Hi ${user.name}, your account is ready. Sign in any time to explore your orders and the latest drops.`
  });
  res.status(201).json({ message: 'Account created. You can now sign in.', user: { id: user.id, name: user.name, email: user.email } });
}));

router.post('/login', asyncRoute(async (req, res) => {
  const email = typeof req.body.email === 'string' ? req.body.email.toLowerCase().trim() : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  if (!emailPattern.test(email) || !password) throw httpError(400, 'Enter your email and password.');
  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw httpError(401, 'Email or password is incorrect.');
  if (user.status !== 'active') throw httpError(403, 'This account has been suspended.');
  const token = jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn: '7d' });
  res.cookie('apnashoes_session', token, cookieOptions());
  res.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role } });
}));

router.post('/logout', (_req, res) => {
  res.clearCookie('apnashoes_session', {
    httpOnly: true,
    secure: process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/'
  });
  res.status(204).end();
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: { id: req.user.id, name: req.user.name, email: req.user.email, role: req.user.role } });
});

export default router;
