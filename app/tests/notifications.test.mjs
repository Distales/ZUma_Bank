import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import pg from 'pg';
import { createApp } from '../server/app.mjs';
import { applyMigrations, loadMigrations } from '../server/migrations.mjs';
import { newSessionToken, sessionHash } from '../server/security.mjs';
import { createTransferService } from '../server/transfer-service.mjs';

test('Comet receives phone transfers after a lost connection without duplicates or cross-client events', {
  skip: !process.env.TEST_DATABASE_URL && 'Set TEST_DATABASE_URL to an isolated PostgreSQL database',
}, async t => {
  const connectionString = process.env.TEST_DATABASE_URL;
  const owner = new pg.Pool({ connectionString });
  const schema = 'comet_test_' + randomUUID().replaceAll('-', '');
  await owner.query('CREATE SCHEMA ' + schema);
  const pool = new pg.Pool({ connectionString, options: '-c search_path=' + schema + ',public' });
  t.after(async () => {
    await pool.end();
    await owner.query('DROP SCHEMA ' + schema + ' CASCADE');
    await owner.end();
  });
  const setup = await pool.connect();
  try {
    await setup.query('BEGIN');
    await setup.query('CREATE TABLE schema_migrations (version text PRIMARY KEY, checksum char(64) NOT NULL)');
    const migrations = await loadMigrations(new URL('../server/migrations/', import.meta.url));
    await applyMigrations(setup, migrations.filter(migration => Number(migration.version.slice(0, 3)) <= 7));
    await setup.query('COMMIT');
  } finally {
    setup.release();
  }

  async function seed(username, phone, initialBalance, firstName) {
    const userId = randomUUID();
    const account = randomUUID();
    const session = newSessionToken();
    await pool.query(
      "INSERT INTO users(id,first_name,last_name,username,phone,password_hash) VALUES($1,$4,'QA',$2,$3,'unused')",
      [userId, username, phone, firstName],
    );
    await pool.query('INSERT INTO accounts(id,user_id,account_number,balance_minor,is_primary) VALUES($1,$2,$3,$4,true)',
      [account, userId, username, initialBalance]);
    await pool.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
      [sessionHash(session), userId]);
    return { userId, account, session, phone };
  }

  const sender = await seed('comet_sender', '+77010001201', 1_000_000, 'Sender');
  const receiver = await seed('comet_receiver', '+77010001202', 0, 'Receiver');
  const server = createApp({
    pool, challengeSecret: 'comet-test-secret-with-at-least-32-bytes',
    turnstileSecret: 'unused', allowedOrigins: ['http://localhost'],
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const endpoint = 'http://127.0.0.1:' + server.address().port + '/api/v1/notifications';
    const poll = (user, query = '', signal) => fetch(endpoint + query, {
      signal, headers: user ? { Cookie: 'zuma_session=' + user.session } : {},
    });
    const read = async (user, query = '') => {
      const response = await poll(user, query);
      assert.equal(response.status, 200);
      return response.json();
    };
    const markRead = (user, throughCursor) => fetch(`${endpoint}/read`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'http://localhost',
        ...(user ? { Cookie: 'zuma_session=' + user.session } : {}) },
      body: JSON.stringify({ throughCursor }),
    });
    assert.equal((await poll(null)).status, 401);
    const first = await read(receiver, '?waitSeconds=0');
    assert.deepEqual(first.items, []);
    assert.ok(first.nextCursor);
    assert.equal((await poll(receiver, '?cursor=invalid')).status, 422);
    const query = cursor => '?waitSeconds=2&cursor=' + encodeURIComponent(cursor);

    const interrupted = new AbortController();
    const abandoned = poll(receiver, query(first.nextCursor), interrupted.signal);
    const cancellation = assert.rejects(abandoned, { name: 'AbortError' });
    await delay(60);
    interrupted.abort();
    await cancellation;

    const transfers = createTransferService(pool);
    const draft = { sourceAccountId: sender.account, target: { type: 'phone', phone: receiver.phone }, amountMinor: 115_025 };
    const firstKey = randomUUID();
    const committed = await transfers.create(sender.userId, draft, 0, firstKey);
    assert.equal((await transfers.create(sender.userId, draft, 0, firstKey)).id, committed.id);
    const recovered = await read(receiver, query(first.nextCursor));
    assert.deepEqual(recovered.items.map(event => [event.type, event.operationId]), [['transfer_received', committed.id]]);
    assert.deepEqual({ sender: recovered.items[0].senderName, amount: recovered.items[0].amountMinor,
      currency: recovered.items[0].currency, readThrough: recovered.readThrough, latestCursor: recovered.latestCursor }, {
      sender: 'Sender QA', amount: 115_025, currency: 'KZT', readThrough: '0', latestCursor: '1',
    });
    assert.notEqual(recovered.nextCursor, first.nextCursor);

    const waiting = read(receiver, query(recovered.nextCursor));
    const pending = Symbol('pending');
    assert.equal(await Promise.race([waiting, delay(120, pending)]), pending);
    const second = await transfers.create(sender.userId, draft, 0, randomUUID());
    const received = await waiting;
    assert.deepEqual(received.items.map(event => event.operationId), [second.id]);
    assert.equal((await markRead(null, received.nextCursor)).status, 401);
    assert.equal((await markRead(sender, received.nextCursor)).status, 422);
    assert.equal((await markRead(receiver, '3')).status, 422);
    const nextTab = read(receiver, `${query(received.nextCursor)}&readThrough=0`);
    assert.equal(await Promise.race([nextTab, delay(120, pending)]), pending);
    const marked = await markRead(receiver, recovered.nextCursor);
    assert.equal(marked.status, 200);
    assert.deepEqual(await marked.json(), { readThrough: '1' });
    assert.deepEqual(await nextTab, { items: [], nextCursor: '2', readThrough: '1', latestCursor: '2' });
    const reloaded = await read(receiver, '?waitSeconds=0');
    assert.equal(reloaded.readThrough, '1');
    assert.equal(reloaded.items.length, 2);
    const allRead = await markRead(receiver, received.nextCursor);
    assert.deepEqual(await allRead.json(), { readThrough: '2' });
    const repeated = await markRead(receiver, recovered.nextCursor);
    assert.deepEqual(await repeated.json(), { readThrough: '2' });
    assert.deepEqual(await read(receiver, '?waitSeconds=0&cursor=' + received.nextCursor), {
      items: [], nextCursor: received.nextCursor, readThrough: '2', latestCursor: '2',
    });
    await transfers.create(sender.userId, draft, 0, randomUUID());
    const unreadAgain = await read(receiver, '?waitSeconds=0&cursor=' + received.nextCursor);
    assert.equal(unreadAgain.readThrough, '2');
    assert.equal(unreadAgain.latestCursor, '3');
    assert.equal(unreadAgain.items.length, 1);
    assert.deepEqual((await read(sender, '?waitSeconds=0')).items, []);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
