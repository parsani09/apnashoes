import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import mongoose from 'mongoose';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import authRoutes from './routes/auth.js';
import productRoutes from './routes/products.js';
import storeRoutes from './routes/store.js';
import commerceRoutes from './routes/commerce.js';
import adminRoutes from './routes/admin.js';
import reviewRoutes from './routes/reviews.js';

const app = express();
const here = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(here, '../client');
const adminRoot = path.resolve(here, '../admin');

app.disable('x-powered-by');
app.use(helmet({
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net', 'https://checkout.razorpay.com'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'https:'],
      connectSrc: ["'self'", 'https://cdn.jsdelivr.net', 'https://checkout.razorpay.com', 'https://api.razorpay.com', 'https:'],
      frameSrc: ['https://api.razorpay.com', 'https://checkout.razorpay.com'],
      frameAncestors: ["'none'"],
      objectSrc: ["'none'"]
    }
  }
}));
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:3000', credentials: true }));
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false }));
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false }));

app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/store', storeRoutes);
app.use('/api/commerce', commerceRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/reviews', reviewRoutes);

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/assets', express.static(path.join(clientRoot, 'assets'), { maxAge: '7d' }));
app.use('/css', express.static(path.join(clientRoot, 'css')));
app.use('/js', express.static(path.join(clientRoot, 'js')));
app.use('/admin/css', express.static(path.join(adminRoot, 'css')));
app.use('/admin/js', express.static(path.join(adminRoot, 'js')));
app.use('/admin', express.static(adminRoot, { extensions: ['html'] }));
app.use(express.static(clientRoot, { extensions: ['html'] }));

app.use((req, res) => res.status(404).json({ error: 'Page or endpoint not found.' }));
app.use((error, _req, res, _next) => {
  if (error?.code === 11000) return res.status(409).json({ error: 'That value is already in use.' });
  if (error?.name === 'ValidationError') return res.status(400).json({ error: error.message });
  if (error?.name === 'CastError') return res.status(400).json({ error: 'Invalid identifier.' });
  console.error(error);
  return res.status(error.status || 500).json({ error: error.status ? error.message : 'Something went wrong.' });
});

const port = Number(process.env.PORT) || 3000;
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('JWT_SECRET must be set to at least 32 characters.');
  process.exit(1);
}

mongoose.connect(process.env.MONGODB_URI || '')
  .then(() => app.listen(port, () => console.log(`APNASHOES listening on http://localhost:${port}`)))
  .catch(error => {
    console.error('MongoDB connection failed:', error.message);
    process.exit(1);
  });
