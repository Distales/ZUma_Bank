import test from 'node:test';
import assert from 'node:assert/strict';
import { createPgAdminStore } from '../server/admin/pg-store.mjs';

function setup(query) {
  const calls = [];
  let released = false;
  const client = {
    async query(sql, parameters) {
      calls.push({ sql, parameters });
      return query(sql, parameters);
    },
    release() { released = true; },
  };
  return {
    store: createPgAdminStore({ connect: async () => client }),
    calls, client, released: () => released,
  };
}

test('store uses one client and commits the action and audit in the same transaction', async () => {
  const { store, calls, client, released } = setup(async () => ({ rows: [] }));
  await store.transaction(async (tx) => {
    assert.equal(tx.client, client);
    await tx.lockRequest('request-id');
    await tx.audit('actor-id', 'request.executed', 'request-id', 0);
  });
  assert.equal(calls[0].sql, 'BEGIN');
  assert.match(calls[1].sql, /FOR UPDATE/);
  assert.match(calls[2].sql, /INSERT INTO admin_module.audit/);
  assert.equal(calls[3].sql, 'COMMIT');
  assert.equal(released(), true);
});

test('failed action rolls back on the same client and releases it', async () => {
  const { store, calls, released } = setup(async () => ({ rows: [] }));
  const failure = new Error('execution failed');
  await assert.rejects(store.transaction(async (tx) => {
    await tx.lockRequest('request-id');
    throw failure;
  }), failure);
  assert.equal(calls.at(-1).sql, 'ROLLBACK');
  assert.equal(calls.some(({ sql }) => sql === 'COMMIT'), false);
  assert.equal(released(), true);
});

test('idempotency locks before checking the key and replays stored JSON result', async () => {
  const oldResult = { id: 'previous' };
  const { store, calls } = setup(async (sql) => ({
    rows: sql.startsWith('SELECT input') ? [{ matches: true, result: oldResult }] : [],
  }));
  const result = await store.transaction((tx) => tx.idempotent('actor', 'scope', 'key', {}, () => {
    throw new Error('must not execute replay');
  }));
  assert.deepEqual(result, oldResult);
  assert.match(calls[1].sql, /pg_advisory_xact_lock/);
  assert.match(calls[2].sql, /input = \$4::jsonb/);
});

test('changed idempotency payload gives conflict and rolls back', async () => {
  const { store, calls } = setup(async (sql) => ({
    rows: sql.startsWith('SELECT input') ? [{ matches: false, result: {} }] : [],
  }));
  await assert.rejects(store.transaction((tx) => tx.idempotent('actor', 'scope', 'key', {}, async () => ({}))),
    { code: 'IDEMPOTENCY_CONFLICT', status: 409 });
  assert.equal(calls.at(-1).sql, 'ROLLBACK');
});

test('technical audit writes to private schema and omits general audit', async () => {
  const { store, calls } = setup(async () => ({ rows: [] }));
  await store.transaction((tx) => tx.technicalAudit('actor', { type: 'block_account' }, 'operation', 0));
  assert.match(calls[1].sql, /INSERT INTO developer_private.audit/);
  assert.equal(calls.some(({ sql }) => sql.includes('admin_module.audit')), false);
});
