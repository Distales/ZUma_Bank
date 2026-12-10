import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from '../server/app.mjs';
import { createDatabase } from '../server/db.mjs';
import { verifyTurnstile } from '../server/security.mjs';
import { cleanupExpired } from '../server/cleanup.mjs';
import { applyMigrations, loadMigrations } from '../server/migrations.mjs';
import { isolatedMigrations } from './isolated-migrations.mjs';
import { createAccountService } from '../server/account-service.mjs';

const databaseUrl = process.env.TEST_DATABASE_URL;
test('registration, sessions, concurrent first accounts and recovery on PostgreSQL', { skip: !databaseUrl }, async () => {
  const { pool, loadUser } = createDatabase(databaseUrl);
  const liveTurnstile = process.env.TURNSTILE_LIVE_TEST === 'true';
  const turnstileToken = liveTurnstile ? 'XXXX.DUMMY.TOKEN.XXXX' : 'verified';
  const app = createApp({ pool, loadUser, challengeSecret: 's'.repeat(32), turnstileSecret: liveTurnstile ? '1x0000000000000000000000000000000AA' : 'test-only', turnstileHostname: liveTurnstile ? 'example.com' : undefined, allowedOrigins: ['http://localhost:5173'], secureCookies: false, turnstileVerifier: liveTurnstile ? verifyTurnstile : async () => true });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const origin = 'http://localhost:5173';
  let cookie = '';
  async function call(path, { method = 'GET', body, headers = {}, session = true } = {}) {
    const requestHeaders = { origin, ...headers };
    if (body !== undefined) requestHeaders['content-type'] = 'application/json';
    if (session && cookie) requestHeaders.cookie = cookie;
    const response = await fetch(base + path, { method, headers: requestHeaders, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await response.text();
    return { response, json: text ? JSON.parse(text) : null };
  }
  try {
    const upgrade = await pool.connect();
    try {
      await upgrade.query('BEGIN');
      const legacySchema = `legacy_${randomUUID().replaceAll('-', '')}`;
      await upgrade.query(`CREATE SCHEMA ${legacySchema}`);
      await upgrade.query(`SET LOCAL search_path TO ${legacySchema}`);
      await upgrade.query('CREATE TABLE schema_migrations(version text PRIMARY KEY, checksum char(64) NOT NULL)');
      const migrations = await isolatedMigrations(legacySchema);
      await applyMigrations(upgrade, migrations.slice(0, 1));
      const [legacyUser, legacyAccount, legacyGrant] = Array.from({ length: 3 }, () => randomUUID());
      await upgrade.query(
        "INSERT INTO users(id,first_name,last_name,username,phone,password_hash) VALUES($1,'Legacy','User','legacy_test','+77010000579','unused')",
        [legacyUser],
      );
      await upgrade.query(
        "INSERT INTO accounts(id,user_id,account_number,balance_minor,is_primary) VALUES($1,$2,'LEGACY-TEST',75000000,true)",
        [legacyAccount, legacyUser],
      );
      await upgrade.query(
        "INSERT INTO initial_account_grants(id,user_id,account_id,amount_minor,created_at) VALUES($1,$2,$3,100000000,'2026-11-20T00:00:00Z')",
        [legacyGrant, legacyUser, legacyAccount],
      );
      await applyMigrations(upgrade, migrations);
      await applyMigrations(upgrade, migrations);
      const history = await upgrade.query(
        'SELECT amount_minor,balance_after_minor,created_at FROM account_ledger WHERE operation_id=$1', [legacyGrant],
      );
      assert.equal(history.rowCount, 1);
      assert.equal(history.rows[0].amount_minor, '100000000');
      assert.equal(history.rows[0].balance_after_minor, '100000000');
      assert.equal(history.rows[0].created_at.toISOString(), '2026-11-20T00:00:00.000Z');
      const current = await upgrade.query('SELECT balance_minor FROM accounts WHERE id=$1', [legacyAccount]);
      assert.equal(current.rows[0].balance_minor, '75000000');
      const constraint = await upgrade.query("SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid='users'::regclass AND conname='users_phone_check'");
      assert.match(constraint.rows[0].definition, /\[067\]/);
    } finally {
      await upgrade.query('ROLLBACK');
      upgrade.release();
    }
    const phone = `+77${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
    const username = `test_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
    const registration = await call('/auth/register/start', { method: 'POST', body: { firstName: '<script>demo</script>', lastName: 'Student', username, phone, password: 'demo-password-123', turnstileToken } });
    assert.equal(registration.response.status, 200);
    const challenge = registration.json;
    const wrongCode = challenge.demoCode === '000000' ? '000001' : '000000';
    const wrong = await call('/auth/register/verify', { method: 'POST', body: { challengeId: challenge.challengeId, code: wrongCode } });
    assert.equal(wrong.json.error.code, 'INVALID_CODE');
    const verified = await call('/auth/register/verify', { method: 'POST', body: { challengeId: challenge.challengeId, code: challenge.demoCode } });
    assert.equal(verified.response.status, 201);
    const setCookie = verified.response.headers.get('set-cookie');
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);
    cookie = setCookie.split(';')[0];
    const duplicate = await call('/auth/register/verify', { method: 'POST', body: { challengeId: challenge.challengeId, code: challenge.demoCode } });
    assert.equal(duplicate.json.error.code, 'CODE_USED');
    assert.equal((await call('/me')).json.username, username);

    const keys = [randomUUID(), randomUUID()];
    const opened = await Promise.all(keys.map((key) => call('/accounts', { method: 'POST', headers: { 'idempotency-key': key } })));
    assert.deepEqual(opened.map((x) => x.response.status), [201, 201]);
    assert.deepEqual(opened.map((x) => x.json.balanceMinor).sort((a, b) => a - b), [0, 100000000]);
    assert.equal(opened.filter((x) => x.json.isPrimary).length, 1);
    const replay = await call('/accounts', { method: 'POST', headers: { 'idempotency-key': keys[0] } });
    assert.deepEqual(replay.json, opened[0].json);
    const simultaneousKey = randomUUID();
    const simultaneous = await Promise.all([0, 1].map(() => call('/accounts', { method: 'POST', headers: { 'idempotency-key': simultaneousKey } })));
    assert.deepEqual(simultaneous[0].json, simultaneous[1].json);
    assert.equal(simultaneous[0].json.balanceMinor, 0);
    const grantCount = await pool.query('SELECT count(*)::int AS count FROM initial_account_grants WHERE user_id=$1', [verified.json.id]);
    assert.equal(grantCount.rows[0].count, 1);
    const history = await call('/transactions');
    assert.equal(history.response.status, 200);
    assert.equal(history.json.items.filter((entry) => entry.kind === 'opening_credit').length, 1);
    const contact = { label: 'Test recipient', phone: '+77010000580' };
    const saved = await call('/recipients', { method: 'POST', body: contact });
    assert.equal(saved.response.status, 201);
    const contactPath = `/recipients/${saved.json.id}`;
    assert.deepEqual((await call(contactPath)).json, saved.json);
    assert.equal((await call('/recipients?limit=1')).json.items[0].id, saved.json.id);
    assert.equal((await call(contactPath, { method: 'PUT', body: { ...contact, label: 'Updated' } })).json.label, 'Updated');
    assert.equal((await call(contactPath, { method: 'DELETE' })).response.status, 204);
    assert.equal((await call(contactPath)).response.status, 404);
    const other = opened.find((x) => !x.json.isPrimary).json;
    const primary = await call(`/accounts/${other.id}/primary`, { method: 'PUT' });
    assert.equal(primary.json.isPrimary, true);
    const listing = await call('/accounts?limit=1');
    assert.equal(listing.json.items.length, 1);
    assert.ok(listing.json.nextCursor);
    const secondPage = await call(`/accounts?limit=1&cursor=${listing.json.nextCursor}`);
    assert.equal(secondPage.json.items.length, 1);
    assert.ok(secondPage.json.nextCursor);
    const thirdPage = await call(`/accounts?limit=1&cursor=${secondPage.json.nextCursor}`);
    assert.equal(thirdPage.json.items.length, 1);
    assert.equal(thirdPage.json.nextCursor, null);
    assert.equal((await call('/accounts?cursor=')).response.status, 422);
    const summary = await fetch(base.replace('/api/v1', '') + '/account-summary', { headers: { cookie } });
    assert.equal(summary.status, 200);
    const summaryHtml = await summary.text();
    assert.match(summaryHtml, /Учебная выписка/);
    assert.match(summaryHtml, /&lt;script&gt;demo&lt;\/script&gt;/);
    assert.doesNotMatch(summaryHtml, /<script>demo<\/script>/);
    const extraIds = Array.from({ length: 23 }, () => randomUUID());
    await pool.query(`INSERT INTO accounts(id,user_id,account_number)
      SELECT value, $1, 'TEST-' || replace(value::text, '-', '') FROM unnest($2::uuid[]) AS value`, [verified.json.id, extraIds]);
    const firstSummary = await fetch(base.replace('/api/v1', '') + '/account-summary', { headers: { cookie } });
    const firstHtml = await firstSummary.text();
    assert.equal((firstHtml.match(/<tr>/g) ?? []).length, 26); // 25 accounts and a heading row
    const next = /href="(\/account-summary\?cursor=[^"]+)"/.exec(firstHtml)?.[1];
    assert.ok(next);
    const lastSummary = await fetch(base.replace('/api/v1', '') + next, { headers: { cookie } });
    assert.equal(lastSummary.status, 200);
    assert.equal(((await lastSummary.text()).match(/<tr>/g) ?? []).length, 2); // one account and a heading row

    const oldCookie = cookie;
    const secondPhone = `+76${String((Number(phone.slice(3)) + 1) % 1e9).padStart(9, '0')}`;
    const otherStart = await call('/auth/register/start', { method: 'POST', body: { firstName: 'Other', lastName: 'Demo', username: `other_${randomUUID().replaceAll('-', '').slice(0, 16)}`, phone: secondPhone, password: 'another-demo-password', turnstileToken } });
    const otherVerified = await call('/auth/register/verify', { method: 'POST', body: { challengeId: otherStart.json.challengeId, code: otherStart.json.demoCode } });
    cookie = otherVerified.response.headers.get('set-cookie').split(';')[0];
    assert.equal((await call(`/accounts/${other.id}/primary`, { method: 'PUT' })).response.status, 404);
    assert.equal((await call('/accounts')).json.items.length, 0);
    const failingKey = randomUUID();
    const failingAccounts = createAccountService(pool, { recordInitialGrant: async (client, grant) => {
      assert.equal((await client.query('SELECT 1 FROM initial_account_grants WHERE id=$1', [grant.id])).rowCount, 1);
      throw new Error('simulated shared journal failure');
    } });
    await assert.rejects(failingAccounts.open(otherVerified.json.id, failingKey), /simulated shared journal failure/);
    assert.equal((await pool.query('SELECT 1 FROM accounts WHERE user_id=$1', [otherVerified.json.id])).rowCount, 0);
    assert.equal((await pool.query('SELECT 1 FROM initial_account_grants WHERE user_id=$1', [otherVerified.json.id])).rowCount, 0);
    assert.equal((await pool.query('SELECT 1 FROM account_opening_keys WHERE user_id=$1', [otherVerified.json.id])).rowCount, 0);
    let hookCalls = 0;
    const linkedAccounts = createAccountService(pool, { recordInitialGrant: async (client, grant) => {
      hookCalls++;
      assert.equal((await client.query('SELECT 1 FROM initial_account_grants WHERE id=$1', [grant.id])).rowCount, 1);
    } });
    const linkedFirst = await linkedAccounts.open(otherVerified.json.id, failingKey);
    const linkedReplay = await linkedAccounts.open(otherVerified.json.id, failingKey);
    assert.deepEqual(linkedReplay, linkedFirst);
    assert.equal(linkedFirst.balanceMinor, 100000000);
    assert.equal(hookCalls, 1);
    cookie = oldCookie;
    assert.equal((await call('/auth/password-reset/start', { method: 'POST', body: { phone: '+70012345678', turnstileToken } })).response.status, 200);
    const unicodeUsername = `range_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const unicodePassword = '😀'.repeat(8);
    const baseRegistration = { firstName: 'Demo', lastName: 'Range', username: unicodeUsername, password: unicodePassword, turnstileToken };
    for (const invalid of ['8705415225', '+70012345678', '+17712345678', '+777012345678']) {
      const rejected = await call('/auth/register/start', { method: 'POST', body: { ...baseRegistration, phone: invalid } });
      assert.equal(rejected.response.status, 422, invalid);
    }
    const validRange = await call('/auth/register/start', { method: 'POST', body: { ...baseRegistration, phone: '+77701234567' } });
    assert.equal(validRange.response.status, 200);
    assert.equal((await call('/auth/register/verify', { method: 'POST', body: { challengeId: validRange.json.challengeId, code: validRange.json.demoCode } })).response.status, 201);
    assert.equal((await call('/auth/login', { method: 'POST', body: { identifier: unicodeUsername, password: unicodePassword }, session: false })).response.status, 200);
    assert.equal((await call('/auth/password-reset/start', { method: 'POST', body: { phone: '+79991234567', turnstileToken } })).response.status, 422);

    const expired = await call('/auth/password-reset/start', { method: 'POST', body: { phone, turnstileToken } });
    await pool.query("UPDATE auth_challenges SET expires_at=now()-interval '1 second' WHERE id=$1", [expired.json.challengeId]);
    const expiredResult = await call('/auth/password-reset/finish', { method: 'POST', body: { challengeId: expired.json.challengeId, code: expired.json.demoCode, newPassword: 'new-demo-password' } });
    assert.equal(expiredResult.json.error.code, 'CODE_EXPIRED');
    const waiting = await call('/auth/password-reset/start', { method: 'POST', body: { phone, turnstileToken } });
    const lock = await pool.connect();
    try {
      await lock.query('BEGIN');
      await lock.query("UPDATE auth_challenges SET expires_at=clock_timestamp()+interval '400 milliseconds' WHERE id=$1", [waiting.json.challengeId]);
      const waitingResult = call('/auth/password-reset/finish', { method: 'POST', body: { challengeId: waiting.json.challengeId, code: waiting.json.demoCode, newPassword: 'new-demo-password' } });
      await new Promise((resolve) => setTimeout(resolve, 800));
      await lock.query('COMMIT');
      assert.equal((await waitingResult).json.error.code, 'CODE_EXPIRED');
    } finally { lock.release(); }
    const reset = await call('/auth/password-reset/start', { method: 'POST', body: { phone, turnstileToken } });
    const resetFinish = await call('/auth/password-reset/finish', { method: 'POST', body: { challengeId: reset.json.challengeId, code: reset.json.demoCode, newPassword: 'new-demo-password' } });
    assert.equal(resetFinish.response.status, 204);
    assert.equal((await call('/me')).response.status, 401);
    assert.equal((await call('/auth/login', { method: 'POST', body: { identifier: username, password: 'demo-password-123' }, session: false })).response.status, 401);
    const login = await call('/auth/login', { method: 'POST', body: { identifier: username, password: 'new-demo-password' }, session: false });
    assert.equal(login.response.status, 200);
    cookie = login.response.headers.get('set-cookie').split(';')[0];
    assert.equal((await call('/auth/logout', { method: 'POST' })).response.status, 204);
    assert.equal((await call('/me')).response.status, 401);
    const concurrentResets = await Promise.all([0, 1].map(() => call('/auth/password-reset/start', { method: 'POST', body: { phone, turnstileToken }, session: false })));
    const outcomes = await Promise.all(concurrentResets.map(({ json }, index) => call('/auth/password-reset/finish', {
      method: 'POST', session: false,
      body: { challengeId: json.challengeId, code: json.demoCode, newPassword: `concurrent-password-${index}` },
    })));
    assert.deepEqual(outcomes.map(({ response }) => response.status).sort(), [204, 422]);
    assert.equal(outcomes.find(({ response }) => response.status === 422).json.error.code, 'CODE_USED');
    await pool.query("UPDATE auth_challenges SET expires_at=clock_timestamp()-interval '25 hours' WHERE id=$1", [expired.json.challengeId]);
    await cleanupExpired(pool);
    assert.equal((await pool.query('SELECT 1 FROM auth_challenges WHERE id=$1', [expired.json.challengeId])).rowCount, 0);
    const migrationClient = await pool.connect();
    try {
      await migrationClient.query('BEGIN');
      const migrations = await loadMigrations(new URL('../server/migrations/', import.meta.url));
      await applyMigrations(migrationClient, [...migrations, { version: '999_test_only', checksum: 'f'.repeat(64), sql: 'CREATE TABLE test_migration_only(id integer)' }]);
      assert.equal((await migrationClient.query("SELECT version FROM schema_migrations WHERE version='999_test_only'")).rowCount, 1);
      await migrationClient.query('ROLLBACK');
    } finally { migrationClient.release(); }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }
});
