import 'dotenv/config';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { User } from './models/index.js';

const { MONGODB_URI, ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
if (!MONGODB_URI || !ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 14) {
  console.error('Set MONGODB_URI, ADMIN_EMAIL, and an ADMIN_PASSWORD of at least 14 characters.');
  process.exit(1);
}

await mongoose.connect(MONGODB_URI);
const email = ADMIN_EMAIL.toLowerCase().trim();
const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 12);
await User.updateOne(
  { email },
  { $set: { name: ADMIN_NAME || 'Store Administrator', email, passwordHash, role: 'admin', status: 'active', emailVerified: true } },
  { upsert: true }
);
console.log(`Administrator account provisioned for ${email}.`);
await mongoose.disconnect();
