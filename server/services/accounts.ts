import { randomBytes } from 'node:crypto';
import { db, schema as s } from '../db/index.js';
import { sha256 } from '../lib/auth.js';

// Never built from the request's Host header, which an attacker controls.
export const appUrl = () => process.env.APP_URL?.replace(/\/$/, '')
  || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '');

export async function resetLink(userId: number) {
  const token = randomBytes(32).toString('hex');
  await db.insert(s.passwordResets).values({ tokenHash: sha256(token), userId, expiresAt: new Date(Date.now() + 3600_000) });
  return `${appUrl()}/reset#${token}`; // the fragment never reaches server logs
}
