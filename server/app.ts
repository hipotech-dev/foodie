import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { env } from './lib/env.js';
import { csrfGuard } from './lib/auth.js';
import { errorHandler, HttpError } from './lib/http.js';
import { publicRouter } from './routes/public.js';
import { adminRouter } from './routes/admin.js';

export const app = express();
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: env.prod ? { directives: { 'img-src': ["'self'", 'data:', 'https://*.public.blob.vercel-storage.com'], 'upgrade-insecure-requests': [] } } : false }));
app.use(express.json({ limit: '100kb', verify: (req, _res, buf) => { (req as { rawBody?: Buffer }).rawBody = buf; } }));
app.use(cookieParser());
app.use('/api', rateLimit({ windowMs: 60_000, limit: env.test ? 100_000 : 300 }), csrfGuard);
app.use('/api/v1/admin', adminRouter);
app.use('/api/v1', publicRouter);
app.use('/api', (_req, _res, next) => next(new HttpError(404, 'NOT_FOUND', 'Unknown endpoint')));
app.use('/uploads', express.static(path.resolve(env.uploadDir), { maxAge: '1y', immutable: true }));
// On Vercel the built site is served by the CDN, not by this function.
if (!process.env.VERCEL && existsSync('dist')) {
  app.use(express.static('dist', { index: false, setHeaders: (res, p) => { if (p.includes('/assets/')) res.setHeader('Cache-Control', 'public,max-age=31536000,immutable'); } }));
  app.get('*', (_req, res) => res.sendFile(path.resolve('dist/index.html')));
}
app.use(errorHandler);
