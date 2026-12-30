import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from './schema.js';

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? 'postgres://pp:pp@localhost:5432/platepack',
  // Serverless instances multiply, so each keeps only a few short-lived connections.
  ...(process.env.VERCEL ? { max: 5, idleTimeoutMillis: 5000 } : {}),
});
export const db = drizzle(pool, { schema });
export { schema };
