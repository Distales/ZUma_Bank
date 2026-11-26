import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { applyMigrations, loadMigrations, normalizeMigrationSql } from '../server/migrations.mjs';

test('Windows and Linux line endings yield identical migration checksums', () => {
  const hash = (sql) => createHash('sha256').update(normalizeMigrationSql(sql)).digest('hex');
  assert.equal(hash('CREATE TABLE example (\n id int\n);\n'), hash('CREATE TABLE example (\r\n id int\r\n);\r\n'));
  assert.notEqual(hash('SELECT 1;\n'), hash('SELECT 2;\n'));
});

test('migration list is ordered and carries a content checksum', async () => {
  const migrations = await loadMigrations(new URL('../server/migrations/', import.meta.url));
  assert.equal(migrations[0].version, '001_core');
  assert.match(migrations[0].checksum, /^[a-f0-9]{64}$/);
});

test('applies only pending migrations in order', async () => {
  const calls = [];
  const migrations = [
    { version: '001_first', checksum: 'a', sql: 'first' },
    { version: '002_second', checksum: 'b', sql: 'second' },
  ];
  const client = { query: async (...args) => { calls.push(args); return { rows: calls.length === 1 ? [{ version: '001_first', checksum: 'a' }] : [] }; } };
  await applyMigrations(client, migrations);
  assert.equal(calls.length, 3);
  assert.equal(calls[1][0], 'second');
  assert.deepEqual(calls[2][1], ['002_second', 'b']);
});

test('rejects edited, missing and out-of-order applied migrations before applying anything', async () => {
  const migrations = [{ version: '001_first', checksum: 'a', sql: 'first' }, { version: '002_second', checksum: 'b', sql: 'second' }];
  for (const rows of [
    [{ version: '001_first', checksum: 'changed' }],
    [{ version: '002_second', checksum: 'b' }],
    [{ version: '001_first', checksum: 'a' }, { version: '003_unknown', checksum: 'c' }],
  ]) {
    let calls = 0;
    const client = { query: async () => { calls++; return { rows }; } };
    await assert.rejects(applyMigrations(client, migrations));
    assert.equal(calls, 1);
  }
});
