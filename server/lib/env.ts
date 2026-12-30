import { randomBytes } from 'node:crypto';
const prod = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;
if (prod && !process.env.APP_SECRET) throw new Error('APP_SECRET is required in production');
export const env = {
  prod,
  test: process.env.NODE_ENV === 'test',
  appSecret: process.env.APP_SECRET || randomBytes(32).toString('hex'),
  webhookSecret: process.env.PAYMENT_WEBHOOK_SECRET || '',
  uploadDir: process.env.UPLOAD_DIR || './uploads',
};
