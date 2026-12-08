import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

// Git may check out CRLF on Windows and LF on Linux. Identical migration
// content must have the same checksum on both systems.
export function normalizeMigrationSql(sql) {
  return sql.replace(/\r\n/g, '\n');
}

// All participants use one ordered sequence; duplicate numbers are an error.
export async function loadMigrations(directory) {
  const names = (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort();
  const usedNumbers = new Set();
  const migrations = [];
  for (const name of names) {
    const match = /^(\d{3})_([a-z0-9_]+)\.sql$/.exec(name);
    if (!match) throw new Error(`Invalid migration filename: ${name}`);
    if (usedNumbers.has(match[1])) throw new Error(`Duplicate migration number: ${match[1]}`);
    usedNumbers.add(match[1]);
    const sql = normalizeMigrationSql(await readFile(new URL(name, directory), 'utf8'));
    migrations.push({ version: name.slice(0, -4), sql, checksum: createHash('sha256').update(sql).digest('hex') });
  }
  if (!migrations.length) throw new Error('No migrations found');
  return migrations;
}

// Caller owns a transaction and a database-wide advisory lock.
export async function applyMigrations(client, migrations) {
  const existing = await client.query('SELECT version, checksum FROM schema_migrations ORDER BY version');
  for (let index = 0; index < existing.rows.length; index++) {
    const applied = existing.rows[index];
    const local = migrations[index];
    if (!local || local.version !== applied.version) throw new Error(`Applied migration ${applied.version} is missing or out of order`);
    if (local.checksum !== applied.checksum) throw new Error(`Migration ${applied.version} was modified after application`);
  }
  for (const migration of migrations.slice(existing.rows.length)) {
    await client.query(migration.sql);
    await client.query('INSERT INTO schema_migrations(version,checksum) VALUES($1,$2)', [migration.version, migration.checksum]);
  }
}
