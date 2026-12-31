if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production' && !process.env.ALLOW_PREVIEW_MIGRATE) {
  console.log('Preview build: database left unchanged');
  process.exit(0);
}
if (process.env.VERCEL && !process.env.DATABASE_URL) {
  console.error('DATABASE_URL is missing. Connect a Postgres database in Vercel Storage, then redeploy.');
  process.exit(1);
}
const { migrate } = await import('drizzle-orm/node-postgres/migrator');
const { db, pool } = await import('./index.js');
await migrate(db, { migrationsFolder: './drizzle' });
await pool.end();
console.log('Migrations applied');
export {};
