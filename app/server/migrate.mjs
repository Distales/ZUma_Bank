import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { applyMigrations, loadMigrations } from './migrations.mjs';

const databaseUrl = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');
const pool = new pg.Pool({ connectionString: databaseUrl, ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined });
const client = await pool.connect();
try {
  await client.query('BEGIN');
  await client.query("SELECT pg_advisory_xact_lock(hashtext('zuma-migrations'))");
  await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, checksum char(64) NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
  const migrations = await loadMigrations(new URL('./migrations/', import.meta.url));
  await applyMigrations(client, migrations);
  if (process.env.MIGRATION_DATABASE_URL) {
    if (new URL(process.env.DATABASE_URL).username !== 'zuma_runtime') {
      throw new Error('Set DATABASE_URL to the zuma_runtime role');
    }
    const runtimeGrants = await readFile(new URL('./admin/grant-runtime.sql', import.meta.url), 'utf8');
    await client.query(runtimeGrants);
  }
  await client.query('COMMIT');
  console.log('Миграции применены');
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  client.release();
  await pool.end();
}
