import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { loadMigrations } from '../server/migrations.mjs';

// Resolve unqualified Mermaid names the same way as the application's SQL.
const qualified = (name) => name.includes('.') ? name : 'public.' + name;
const design = await readFile(new URL('../../docs/database-design.md', import.meta.url), 'utf8');
const entities = [];
for (const [, diagram] of design.matchAll(/^```mermaid\s+erDiagram\b([\s\S]*?)^```/gm)) {
  for (const [, name, fields] of diagram.matchAll(/^\s*"?([\w.]+)"?\s*\{([^{}]+)\}/gm)) {
    entities.push({ table: qualified(name), fields });
  }
}

test('the ER diagrams cover every application table created by the migrations', async () => {
  const migrations = await loadMigrations(new URL('../server/migrations/', import.meta.url));
  const tables = migrations.flatMap(({ sql }) =>
    Array.from(sql.matchAll(/^CREATE TABLE (?:IF NOT EXISTS )?([\w.]+)/gim), ([, name]) => qualified(name)));
  assert.ok(tables.length > 0);
  assert.deepEqual(entities.map(({ table }) => table).sort(), tables.sort());
});

const connectionString = process.env.TEST_DATABASE_URL;
test('ER columns and key membership agree with the migrated PostgreSQL schema', { skip: !connectionString }, async (t) => {
  const { default: pg } = await import('pg');
  const client = new pg.Client({ connectionString });
  await client.connect();
  t.after(() => client.end());
  const { rows } = await client.query(`
    SELECT n.nspname || '.' || c.relname || '.' || a.attname AS field,
           bool_or(k.contype = 'p') IS TRUE AS pk,
           bool_or(k.contype = 'f') IS TRUE AS fk
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    LEFT JOIN pg_catalog.pg_constraint k ON k.conrelid = c.oid AND a.attnum = ANY(k.conkey)
    WHERE c.relkind = 'r' AND n.nspname IN ('public', 'admin_module', 'developer_private')
      AND c.relname <> 'schema_migrations'
    GROUP BY n.nspname, c.relname, a.attname
  `);
  const fields = entities.flatMap(({ table, fields }) =>
    fields.trim().split(/\r?\n/).map(line => {
      const [, column, ...keys] = line.trim().split(/[\s,]+/);
      return { field: table + '.' + column, pk: keys.includes('PK'), fk: keys.includes('FK') };
    }));
  const byName = (a, b) => a.field.localeCompare(b.field);
  assert.deepEqual(fields.sort(byName), rows.sort(byName));
});
