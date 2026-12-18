import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import pg from 'pg';
import { createApp } from '../server/app.mjs';
import { ensureSuperadmin } from '../server/admin-adapters.mjs';
import { newSessionToken, sessionHash } from '../server/security.mjs';

test('the shared HTTP app applies admin votes, technical actions and private audit on PostgreSQL', {
  skip: !process.env.TEST_DATABASE_URL && 'Set TEST_DATABASE_URL to an isolated migrated PostgreSQL database',
}, async t => {
  const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
  t.after(() => pool.end());
  const runtime = process.env.TEST_RUNTIME_DATABASE_URL
    ? new pg.Pool({ connectionString: process.env.TEST_RUNTIME_DATABASE_URL })
    : pool;
  if (runtime !== pool) {
    t.after(() => runtime.end());
    await assert.rejects(runtime.query('SELECT * FROM developer_private.audit'), { code: '42501' });
  }
  const origin = 'http://localhost:5173';
  const server = createApp({
    pool: runtime, challengeSecret: 'admin-test-secret-with-at-least-32-bytes',
    turnstileSecret: 'unused', allowedOrigins: [origin], secureCookies: false,
    turnstileVerifier: async () => true,
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  let index = 0;
  async function account(role) {
    index += 1;
    const id = randomUUID();
    const phone = '+777000032' + String(index).padStart(2, '0');
    const login = 'adm_qa_' + id.replaceAll('-', '').slice(0, 18);
    const token = newSessionToken();
    await pool.query(
      "INSERT INTO users(id,first_name,last_name,username,phone,password_hash,role) VALUES($1,'Demo','QA',$2,$3,'unused',$4)",
      [id, login, phone, role],
    );
    await pool.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
      [sessionHash(token), id]);
    return { id, phone, token, login };
  }
  async function call(path, actor, { body, expect = 200, key } = {}) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/v1' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(actor && { Cookie: 'zuma_session=' + actor.token }),
        ...(body !== undefined && { 'Content-Type': 'application/json', Origin: origin }),
        ...(key && { 'Idempotency-Key': key }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = response.status === 204 ? null : await response.json();
    assert.equal(response.status, expect, path + ' returned ' + (result?.error?.code ?? response.status));
    return result;
  }

  const developerInput = {
    firstName: 'Demo', lastName: 'Developer', username: 'qa_bootstrap_super',
    phone: '+77700003299', password: 'bootstrap-development-test-password',
  };
  assert.equal(await ensureSuperadmin(runtime, developerInput), true);
  assert.equal(await ensureSuperadmin(runtime, developerInput), false);
  await assert.rejects(ensureSuperadmin(runtime, { ...developerInput, username: 'second_super' }),
    { code: 'SUPERADMIN_ALREADY_EXISTS' });
  const login = await fetch('http://127.0.0.1:' + server.address().port + '/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ identifier: developerInput.username, password: developerInput.password }),
  });
  assert.equal(login.status, 200);
  const superUser = await login.json();
  assert.equal(superUser.role, 'superadmin');
  const superadmin = { id: superUser.id, token: login.headers.getSetCookie()[0].split(';')[0].split('=')[1] };
  const actor = await account('admin');
  const approver = await account('admin');
  const finalApprover = await account('admin');
  const customer = await account('client');
  const promote = await account('client');
  const accountId = randomUUID();
  await pool.query("INSERT INTO accounts (id,user_id,account_number,balance_minor,is_primary) VALUES($1,$2,$3,50000,true)",
    [accountId, customer.id, accountId]);
  const balance = async () => Number((await pool.query('SELECT balance_minor FROM accounts WHERE id=$1', [accountId])).rows[0].balance_minor);
  const newAdmin = {
    firstName: 'Demo', lastName: 'Admin', username: 'qa_created_' + randomUUID().slice(0, 8),
    phone: '+77700003298', password: 'separate-development-password',
  };
  assert.equal((await call('/technical/admins', actor, { body: newAdmin, expect: 403 })).error.code, 'FORBIDDEN');
  const created = await call('/technical/admins', superadmin, { body: newAdmin, expect: 201 });
  assert.equal(created.role, 'admin');
  assert.equal(Object.hasOwn(created, 'password'), false);
  const logged = await call('/auth/login', null, { body: { identifier: newAdmin.username, password: newAdmin.password } });
  assert.equal(logged.id, created.id);

  const submit = body => call('/admin/requests', actor, { body, key: randomUUID(), expect: 201 });
  const vote = (request, voter, body = { type: 'approve' }, expect = 200) =>
    call('/admin/requests/' + request.id + '/decisions', voter, { body, expect });
  async function approve(request) {
    assert.equal((await vote(request, approver)).status, 'pending');
    const result = await vote(request, finalApprover);
    assert.equal(result.status, 'executed');
    assert.equal(result.decisions.length, 2);
  }
  const lookup = '/admin/users?identifier=';
  const found = await call(lookup + customer.login.toUpperCase(), actor);
  assert.equal(found.accounts[0].id, accountId);
  assert.equal((await call(lookup + customer.id, superadmin)).username, customer.login);
  await call(lookup + customer.login, customer, { expect: 403 });
  await call(lookup + developerInput.username, actor, { expect: 404 });
  await call('/admin/requests', actor, { body: { type: 'block_account', accountId: customer.id, reason: 'Wrong target type' }, key: randomUUID(), expect: 404 });
  const credit = await submit({ type: 'credit_account', accountId, amountMinor: 1_500, reason: 'QA credit' });
  assert.equal(credit.initiatorUsername, actor.login);
  assert.equal(credit.targetUsername, customer.login);
  assert.equal((await vote(credit, actor, undefined, 403)).error.code, 'SELF_REVIEW');
  assert.equal((await vote(credit, approver)).status, 'pending');
  assert.equal(await balance(), 50_000);
  assert.equal((await vote(credit, approver, undefined, 409)).error.code, 'ALREADY_REVIEWED');
  const executed = await vote(credit, finalApprover);
  assert.equal(executed.status, 'executed');
  assert.deepEqual(executed.decisions.map(item => item.reviewerUsername), [approver.login, finalApprover.login]);
  assert.equal(await balance(), 51_500);
  assert.equal((await vote(credit, finalApprover, undefined, 409)).error.code, 'NOT_PENDING');
  assert.equal(await balance(), 51_500);

  const rejected = await submit({ type: 'debit_account', accountId, amountMinor: 500, reason: 'QA rejection' });
  assert.equal((await vote(rejected, approver, { type: 'reject', reason: 'wrong amount' })).decisions[0].reason, 'wrong amount');
  assert.equal((await vote(rejected, finalApprover, undefined, 409)).error.code, 'NOT_PENDING');

  const expiring = await submit({ type: 'block_account', accountId, reason: 'QA expiry' });
  await pool.query("UPDATE admin_module.requests SET data=data||$2::jsonb WHERE id=$1", [expiring.id,
    { createdAt: Date.now() - 86_400_000, expiresAt: Date.now() }]);
  const beforeExpiry = (await call('/admin/audit', actor, { })).items.length;
  assert.equal((await call('/admin/requests/' + expiring.id, superadmin)).status, 'expired');
  assert.equal((await call('/admin/audit', actor)).items.length, beforeExpiry);
  assert.equal((await vote(expiring, approver, undefined, 409)).error.code, 'EXPIRED');

  await approve(await submit({ type: 'block_account', accountId, reason: 'QA block' }));
  assert.equal((await pool.query('SELECT status FROM accounts WHERE id=$1', [accountId])).rows[0].status, 'blocked');
  await approve(await submit({ type: 'unblock_account', accountId, reason: 'QA unblock' }));
  await approve(await submit({ type: 'debit_account', accountId, amountMinor: 500, reason: 'QA debit' }));
  assert.equal(await balance(), 51_000);
  const roleChange = { type: 'change_role', userId: promote.id, newRole: 'admin', reason: 'QA promotion' };
  await call('/admin/requests', actor, { body: roleChange, key: randomUUID(), expect: 403 });
  await call('/technical/actions', actor, { body: roleChange, key: randomUUID(), expect: 403 });
  await call('/technical/actions', superadmin, { body: roleChange, key: randomUUID() });
  assert.equal((await pool.query('SELECT role FROM users WHERE id=$1', [promote.id])).rows[0].role, 'admin');
  assert.equal((await call('/me', promote, { expect: 401 })).error.code, 'SESSION_REQUIRED');

  const reset = await call('/auth/password-reset/start', null, {
    body: { phone: newAdmin.phone, turnstileToken: 'unused' },
  });
  assert.equal((await call('/auth/password-reset/finish', null, {
    body: { challengeId: reset.challengeId, code: reset.demoCode, newPassword: 'forbidden-reset-password' }, expect: 422,
  })).error.code, 'INVALID_CODE');

  const key = randomUUID();
  const technical = { key, body: { type: 'credit_account', accountId, amountMinor: 200, reason: 'QA technical' } };
  const direct = await call('/technical/actions', superadmin, technical);
  assert.equal((await call('/technical/actions', superadmin, technical)).operationId, direct.operationId);
  assert.equal(await balance(), 51_200);
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM developer_private.audit WHERE actor_id=$1', [superadmin.id])).rows[0].count, 5);
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM admin_module.audit WHERE actor_id=$1', [superadmin.id])).rows[0].count, 0);
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM account_ledger WHERE account_id=$1', [accountId])).rows[0].count, 3);
  assert.equal((await call('/technical/users', null, { expect: 401 })).error.code, 'SESSION_REQUIRED');
  assert.equal((await call('/technical/users', actor, { expect: 403 })).error.code, 'FORBIDDEN');
  assert.equal((await call('/technical/users', customer, { expect: 403 })).error.code, 'FORBIDDEN');
  await approve(await submit({ type: 'block_client', userId: customer.id, reason: 'QA client block' }));
  assert.equal((await call('/accounts', customer, { expect: 401 })).error.code, 'SESSION_REQUIRED');

  const invalidPage = await call('/technical/users?limit=0', superadmin, { expect: 422 });
  assert.equal(invalidPage.error.code, 'VALIDATION_FAILED');
  const directory = new Map();
  let cursor;
  let pages = 0;
  do {
    const query = new URLSearchParams({ limit: '2' });
    if (cursor) query.set('cursor', cursor);
    const page = await call('/technical/users?' + query, superadmin);
    assert.ok(page.items.length <= 2);
    for (const user of page.items) {
      assert.equal(directory.has(user.id), false);
      assert.deepEqual(Object.keys(user).sort(), ['blocked', 'id', 'role', 'username']);
      assert.ok(user.username);
      directory.set(user.id, user);
    }
    cursor = page.nextCursor;
    pages += 1;
    assert.ok(pages <= 100, 'cursor must advance');
  } while (cursor);
  assert.ok(pages > 1);
  assert.deepEqual(directory.get(superadmin.id), {
    id: superadmin.id, username: developerInput.username, role: 'superadmin', blocked: false,
  });
  assert.equal(directory.get(created.id)?.username, newAdmin.username);
  assert.equal(directory.get(customer.id)?.role, 'client');
  assert.equal(directory.get(customer.id)?.blocked, true);
  const general = await call('/admin/audit?limit=100', superadmin);
  const creditEvent = general.items.find(row => row.requestId === credit.id && row.outcome === 'executed');
  assert.equal(creditEvent.targetUsername, customer.login);
  assert.equal(creditEvent.reason, 'QA credit');
  await call('/technical/audit', actor, { expect: 403 });
  const developerAudit = await call('/technical/audit?limit=100', superadmin);
  assert.ok(developerAudit.items.some(row => row.operationId === direct.operationId && row.actorUsername === developerInput.username && row.targetUsername === customer.login));
  const managed = await account('client');
  const opening = { type: 'open_account', userId: managed.id, reason: 'QA account opening' };
  await call('/technical/actions', actor, { body: opening, key: randomUUID(), expect: 403 });
  const openingKey = randomUUID();
  const firstManaged = await call('/technical/actions', superadmin, { body: opening, key: openingKey });
  assert.equal((await call('/technical/actions', superadmin, { body: opening, key: openingKey })).accountId, firstManaged.accountId);
  const secondManaged = await call('/technical/actions', superadmin, { body: opening, key: randomUUID() });
  const managedAccounts = (await call(lookup + managed.id, actor)).accounts;
  assert.equal(managedAccounts.length, 2);
  assert.deepEqual(managedAccounts.map(item => [item.id, item.balanceMinor, item.isPrimary]),
    [[firstManaged.accountId, 100_000_000, true], [secondManaged.accountId, 0, false]]);
  const adjustment = { type: 'set_account_balance', accountId: secondManaged.accountId, balanceMinor: 123_456, reason: 'QA absolute balance' };
  await call('/technical/actions', actor, { body: adjustment, key: randomUUID(), expect: 403 });
  await call('/technical/actions', superadmin, { body: { ...adjustment, balanceMinor: -1 }, key: randomUUID(), expect: 422 });
  for (const target of [123_456, 123_456, 0]) {
    await call('/technical/actions', superadmin, { body: { ...adjustment, balanceMinor: target }, key: randomUUID() });
    assert.equal((await call(lookup + managed.id, actor)).accounts.find(item => item.id === secondManaged.accountId).balanceMinor, target);
  }
  const history = (await call('/transactions', managed)).items.filter(item => item.accountId === secondManaged.accountId);
  assert.deepEqual(history.map(item => item.kind).sort(), ['manual_credit', 'manual_debit']);
  const managedClose = { type: 'delete_account', accountId: firstManaged.accountId, reason: 'QA closure' };
  await call('/technical/actions', superadmin, { body: managedClose, key: randomUUID() });
  assert.deepEqual((await call('/accounts', managed)).items.map(item => [item.id, item.isPrimary]), [[secondManaged.accountId, true]]);
  const projected = await call('/technical/audit?limit=100', superadmin);
  assert.ok(projected.items.some(row => row.action === 'open_account' && row.targetId === firstManaged.accountId));

  const removeAccount = { type: 'delete_account', accountId, reason: 'QA close historical account' };
  await call('/technical/actions', actor, { body: removeAccount, key: randomUUID(), expect: 403 });
  await call('/technical/actions', superadmin, { body: removeAccount, key: randomUUID() });
  assert.equal((await call(lookup + customer.id, actor)).accounts[0].status, 'closed');
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM account_ledger WHERE account_id=$1', [accountId])).rows[0].count, 3);
  const removeUser = { type: 'delete_user', userId: customer.id, reason: 'QA remove customer' };
  await call('/technical/actions', actor, { body: removeUser, key: randomUUID(), expect: 403 });
  await pool.query("INSERT INTO client_goals(id,user_id,title) VALUES($1,$2,'Private goal')", [randomUUID(), customer.id]);
  await call('/technical/actions', superadmin, { body: removeUser, key: randomUUID() });
  await call(lookup + customer.id, actor, { expect: 404 });
  assert.deepEqual((await pool.query('SELECT phone,blocked,deleted_at IS NOT NULL AS removed FROM users WHERE id=$1', [customer.id])).rows[0], { phone: null, blocked: true, removed: true });
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM client_goals WHERE user_id=$1', [customer.id])).rows[0].count, 0);
  await call('/technical/actions', superadmin, { body: { ...removeUser, userId: superadmin.id }, key: randomUUID(), expect: 404 });
  assert.equal((await pool.query("SELECT count(*)::int AS count FROM developer_private.audit WHERE actor_id=$1 AND action->>'type'='list_users'", [superadmin.id])).rows[0].count, pages);
  assert.equal((await pool.query('SELECT count(*)::int AS count FROM admin_module.audit WHERE actor_id=$1', [superadmin.id])).rows[0].count, 0);

  for (const path of ['/admin/requests', '/admin/audit', '/technical/audit']) {
    const all = await call(path + '?limit=100', superadmin);
    assert.ok(all.items.length > 3, path);
    const expected = all.items.toSorted((a, b) =>
      Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id));
    assert.deepEqual(all.items.map(row => row.id), expected.map(row => row.id), path);
    const start = await call(path + '?limit=2', superadmin);
    const more = await call(path + '?limit=2&cursor=' + start.nextCursor, superadmin);
    assert.deepEqual([...start.items, ...more.items].map(row => row.id), expected.slice(0, 4).map(row => row.id), path);
  }
});
