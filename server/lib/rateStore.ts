import type { Store } from 'express-rate-limit';
import { pool } from '../db/index.js';

/** Counters live in PostgreSQL so limits hold across serverless instances. */
export function pgStore(prefix: string): Store {
  let windowMs = 60_000;
  return {
    localKeys: false,
    prefix,
    init(options) { windowMs = options.windowMs; },
    async increment(key) {
      const { rows } = await pool.query(
        `insert into rate_limits (key, hits, reset_at) values ($1, 1, now() + $2 * interval '1 millisecond')
         on conflict (key) do update set
           hits = case when rate_limits.reset_at <= now() then 1 else rate_limits.hits + 1 end,
           reset_at = case when rate_limits.reset_at <= now() then excluded.reset_at else rate_limits.reset_at end
         returning hits, reset_at`, [prefix + key, windowMs]);
      if (Math.random() < 0.01) await pool.query('delete from rate_limits where reset_at < now()');
      return { totalHits: rows[0].hits as number, resetTime: rows[0].reset_at as Date };
    },
    async decrement(key) { await pool.query('update rate_limits set hits = greatest(hits - 1, 0) where key = $1', [prefix + key]); },
    async resetKey(key) { await pool.query('delete from rate_limits where key = $1', [prefix + key]); },
  };
}
