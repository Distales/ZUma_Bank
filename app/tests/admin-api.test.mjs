import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { randomUUID } from 'node:crypto';
import { createAdminRouter } from '../server/admin/router.mjs';
import { createAdminService } from '../server/admin/service.mjs';
import { AdminError } from '../server/admin/errors.mjs';

const ids = Array.from({ length: 6 }, () => randomUUID());
const [initiator, reviewer1, reviewer2, technical, client] = ids;
const action = { type: 'block_account', accountId: randomUUID(), reason: 'Проверка' };

// Serialized, rollback-capable test double. PostgreSQL locking is tested separately.
function memoryStore() {
  let state = { requests: new Map(), audit: [], technical: [], keys: new Map(), executions: [] };
  let queue = Promise.resolve();
  return {
    state: () => structuredClone(state),
    transaction(work) {
      const pending = queue.then(async () => {
        const draft = structuredClone(state);
        const tx = {
          client: draft,
          insertRequest: async (request) => draft.requests.set(request.id, request),
          lockRequest: async (id) => draft.requests.get(id),
          saveRequest: async (request) => draft.requests.set(request.id, request),
          describeRequests: async requests => requests,
          audit: async (actorId, name, targetId, now) => draft.audit.push({
            id: randomUUID(), actorId, action: name, targetId, createdAt: new Date(now).toISOString(),
          }),
          technicalAudit: async (...record) => draft.technical.push(record),
          listRequests: async () => ({ items: [...draft.requests.values()], nextCursor: null }),
          listAudit: async () => ({ items: draft.audit, nextCursor: null }),
          idempotent: async (actorId, scope, key, input, run) => {
            const name = [actorId, scope, key].join('/');
            const previous = draft.keys.get(name);
            if (previous) {
              if (JSON.stringify(input) !== previous.input) throw new AdminError('IDEMPOTENCY_CONFLICT', 409);
              return previous.result;
            }
            const result = await run();
            draft.keys.set(name, { input: JSON.stringify(input), result: structuredClone(result) });
            return result;
          },
        };
        const result = await work(tx);
        state = draft;
        return result;
      });
      queue = pending.catch(() => {});
      return pending;
    },
  };
}

async function setup(t) {
  const store = memoryStore();
  let now = Date.UTC(2026, 10, 23);
  let failAction = false;
  const roles = new Map([[initiator, 'admin'], [reviewer1, 'admin'], [reviewer2, 'admin'],
    [technical, 'superadmin'], [client, 'client']]);
  const service = createAdminService({
    store,
    clock: () => now,
    resolveActor: async (tx, id) => {
      assert.ok(Array.isArray(tx.executions), 'resolver receives the transaction client');
      return roles.has(id) ? { id, role: roles.get(id) } : null;
    },
    validateTarget: async () => {},
    executeAction: async (tx, input, context) => {
      tx.executions.push({ input, context });
      if (failAction) throw new AdminError('ACTION_NOT_APPLICABLE', 409);
    },
    createAdministrator: async (tx, input) => ({ ...input, id: randomUUID() }),
  });
  const app = express();
  // Test-only session stub. Production must use the shared verified-session middleware.
  app.use((req, res, next) => {
    const id = req.get('x-test-user');
    if (roles.has(id)) req.user = { id, role: roles.get(id) };
    next();
  });
  app.use('/api/v1', createAdminRouter({ service, allowedOrigins: ['https://zuma.test'] }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  async function call(path, { user = initiator, body, method = body ? 'POST' : 'GET',
    key = randomUUID(), origin = 'https://zuma.test' } = {}) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/v1' + path, {
      method,
      headers: { 'content-type': 'application/json', origin, 'x-test-user': user ?? '', 'idempotency-key': key },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }
  const create = () => call('/admin/requests', { body: action });
  const vote = (id, user, body = { type: 'approve' }) => call('/admin/requests/' + id + '/decisions', { user, body });
  return { store, roles, call, create, vote, advance: () => { now += 86400000; },
    fail: (value) => { failAction = value; } };
}

test('normal HTTP flow returns contract dates and executes once after two reviewers', async (t) => {
  const { create, vote, store } = await setup(t);
  const created = await create();
  assert.equal(created.status, 201);
  assert.equal(created.body.createdAt, '2026-11-23T00:00:00.000Z');
  const id = created.body.id;
  assert.equal((await vote(id, reviewer1)).body.status, 'pending');
  assert.equal((await vote(id, reviewer2)).body.status, 'executed');
  assert.equal((await vote(id, reviewer2)).status, 409);
  assert.equal(store.state().executions.length, 1);
  assert.equal(store.state().audit.at(-1).action, 'request.executed');
});

test('access, origin and contract validation errors have public error envelopes', async (t) => {
  const { call } = await setup(t);
  for (const [options, code, status] of [
    [{ user: null }, 'SESSION_REQUIRED', 401],
    [{ user: client }, 'FORBIDDEN', 403],
    [{ body: action, origin: 'https://other.test' }, 'INVALID_ORIGIN', 403],
    [{ body: { ...action, initiatorId: reviewer1 } }, 'VALIDATION_FAILED', 422],
    [{ body: action, key: 'bad-key' }, 'VALIDATION_FAILED', 422],
  ]) {
    const response = await call('/admin/requests', options);
    assert.equal(response.status, status);
    assert.equal(response.body.error.code, code);
    assert.ok(response.body.error.requestId);
  }
  assert.equal((await call('/admin/requests?limit=101')).status, 422);
  assert.equal((await call('/admin/requests/not-a-uuid')).status, 422);
});

test('self review, duplicate review and rejection are enforced through HTTP', async (t) => {
  const { create, vote } = await setup(t);
  const { body: { id } } = await create();
  assert.equal((await vote(id, initiator)).body.error.code, 'SELF_REVIEW');
  await vote(id, reviewer1);
  assert.equal((await vote(id, reviewer1)).body.error.code, 'ALREADY_REVIEWED');
  assert.equal((await vote(id, reviewer2, { type: 'reject', reason: 'Ошибка' })).body.status, 'rejected');
  assert.equal((await vote(id, reviewer2)).body.error.code, 'NOT_PENDING');
});

test('expiry is committed together with audit even when response is EXPIRED', async (t) => {
  const { create, vote, advance, store } = await setup(t);
  const { body: { id } } = await create();
  advance();
  assert.equal((await vote(id, reviewer1)).body.error.code, 'EXPIRED');
  assert.equal(store.state().requests.get(id).status, 'expired');
  assert.equal(store.state().audit.at(-1).action, 'request.expired');
});

test('failed action rolls back second vote, effects and audit and can be retried', async (t) => {
  const { create, vote, fail, store } = await setup(t);
  const { body: { id } } = await create();
  await vote(id, reviewer1);
  const before = store.state();
  fail(true);
  assert.equal((await vote(id, reviewer2)).status, 409);
  assert.deepEqual(store.state(), before);
  fail(false);
  assert.equal((await vote(id, reviewer2)).body.status, 'executed');
});

test('parallel second reviews lead to one action in the serialized store', async (t) => {
  const { create, vote, store } = await setup(t);
  const { body: { id } } = await create();
  await vote(id, reviewer1);
  const results = await Promise.all([vote(id, reviewer2), vote(id, reviewer2)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal(store.state().executions.length, 1);
});

test('idempotent create returns original snapshot and rejects changed action', async (t) => {
  const { call, vote, store } = await setup(t);
  const key = randomUUID();
  const created = await call('/admin/requests', { body: action, key });
  await vote(created.body.id, reviewer1);
  const repeated = await call('/admin/requests', { body: action, key });
  assert.deepEqual(repeated, created);
  assert.equal((await call('/admin/requests', { body: { ...action, reason: 'другая' }, key })).status, 409);
  assert.equal(store.state().requests.size, 1);
});

test('technical actions use only developer audit, are idempotent and deny ordinary admins', async (t) => {
  const { call, store } = await setup(t);
  assert.equal((await call('/technical/actions', { body: action })).status, 403);
  const key = randomUUID();
  const response = await call('/technical/actions', { user: technical, body: action, key });
  assert.equal(response.body.status, 'executed');
  assert.deepEqual(await call('/technical/actions', { user: technical, body: action, key }), response);
  assert.equal(store.state().audit.length, 0);
  assert.equal(store.state().technical.length, 1);
  assert.equal(store.state().executions.length, 1);
});

test('create administrator never returns or audits password', async (t) => {
  const { call, store } = await setup(t);
  const input = { firstName: 'А', lastName: 'Б', username: 'admin', phone: '+77010000001', password: 'private-test' };
  assert.equal((await call('/technical/admins', { body: input })).status, 403);
  const response = await call('/technical/admins', { user: technical, body: input });
  assert.equal(response.status, 201);
  assert.equal(response.body.role, 'admin');
  assert.equal(response.body.password, undefined);
  assert.equal(JSON.stringify(store.state().technical).includes(input.password), false);
});

test('current role is checked inside transaction even when session carries old role', async (t) => {
  const { create, vote, roles, store } = await setup(t);
  const { body: { id } } = await create();
  await vote(id, reviewer1);
  roles.set(initiator, 'client');
  assert.equal((await vote(id, reviewer2)).body.error.code, 'REQUEST_PARTICIPANT_INELIGIBLE');
  assert.equal(store.state().executions.length, 0);
});

test('ordinary admins cannot create role changes or execute a pending role change from before the restriction', async (t) => {
  const { call, vote, store } = await setup(t);
  const roleChange = { type: 'change_role', userId: client, newRole: 'admin', reason: 'Existing role request' };
  assert.equal((await call('/admin/requests', { body: roleChange })).status, 403);
  const id = randomUUID();
  await store.transaction(tx => tx.insertRequest({
    id, initiatorId: initiator, action: roleChange, createdAt: Date.UTC(2026, 10, 23),
    expiresAt: Date.UTC(2026, 10, 24), executedAt: null, status: 'pending',
    decisions: [{ type: 'approve', reviewerId: reviewer1, decidedAt: Date.UTC(2026, 10, 23) }],
  }));
  assert.equal((await vote(id, reviewer2)).body.error.code, 'FORBIDDEN');
  assert.equal(store.state().executions.length, 0);
});

test('an approval from a demoted reviewer cannot authorize the action', async (t) => {
  const { create, vote, roles, store } = await setup(t);
  const { body: { id } } = await create();
  assert.equal((await vote(id, reviewer1)).status, 200);
  roles.set(reviewer1, 'client');
  const result = await vote(id, reviewer2);
  assert.equal(result.status, 409);
  assert.equal(result.body.error.code, 'REQUEST_PARTICIPANT_INELIGIBLE');
  assert.equal(store.state().executions.length, 0);
});
