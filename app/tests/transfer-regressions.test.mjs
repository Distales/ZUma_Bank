import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import pg from 'pg';
import { createApp } from '../server/app.mjs';
import { newSessionToken, sessionHash } from '../server/security.mjs';
import { createTransferService } from '../server/transfer-service.mjs';

const database = { skip: !process.env.TEST_DATABASE_URL && 'Requires a fresh migrated PostgreSQL database' };
const origin = 'http://localhost:5173';

async function setup(t) {
  const pool = new pg.Pool({ connectionString: process.env.TEST_RUNTIME_DATABASE_URL || process.env.TEST_DATABASE_URL });
  t.after(() => pool.end());
  async function customer(phone) {
    const id = randomUUID(), account = randomUUID(), token = newSessionToken();
    await pool.query(`INSERT INTO users(id,phone,username,first_name,last_name,password_hash)
      VALUES ($1,$2,$3,'Demo','Client','unused')`, [id, phone, 'qa_' + id.slice(0, 8)]);
    await pool.query(`INSERT INTO accounts(id,user_id,account_number,balance_minor,is_primary)
      VALUES ($1,$2,$3,100000000,true)`, [account, id, account]);
    await pool.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
      [sessionHash(token), id]);
    return { id, account, token, phone };
  }
  return { pool, customer };
}

test('simultaneous A to B and B to A transfers both return 201 and replay exactly once', database, async t => {
  const { pool, customer } = await setup(t);
  const [a, b] = await Promise.all([customer('+77015111001'), customer('+77015111002')]);
  const server = createApp({ pool, allowedOrigins: [origin], challengeSecret: randomUUID(), turnstileSecret: 'unused' })
    .listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  async function send(from, to, amountMinor, key) {
    const result = await fetch('http://127.0.0.1:' + server.address().port + '/api/v1/transfers', {
      method: 'POST',
      headers: { origin, 'Content-Type': 'application/json', 'Idempotency-Key': key, Cookie: 'zuma_session=' + from.token },
      body: JSON.stringify({ sourceAccountId: from.account, target: { type: 'phone', phone: to.phone },
        amountMinor, expectedFeeMinor: 0 }),
    });
    const body = await result.json();
    assert.equal(result.status, 201, body.error?.code);
    return body.id;
  }
  const ids = new Set();
  for (let i = 0; i < 3; i++) {
    const x = randomUUID(), y = randomUUID();
    const pair = () => Promise.all([send(a, b, 1000, x), send(b, a, 2000, y)]);
    const completed = await pair();
    assert.deepEqual(await pair(), completed);
    completed.forEach(id => ids.add(id));
  }
  assert.equal(ids.size, 6);
  for (const [user, expected] of [[a, 100003000], [b, 99997000]]) {
    const balance = await pool.query('SELECT balance_minor FROM accounts WHERE id=$1', [user.account]);
    assert.equal(Number(balance.rows[0].balance_minor), expected);
    const ledger = await pool.query('SELECT operation_id FROM account_ledger WHERE account_id=$1', [user.account]);
    assert.equal(ledger.rowCount, 6);
    assert.deepEqual(new Set(ledger.rows.map(row => row.operation_id)), ids);
    const notifications = await pool.query('SELECT operation_id FROM transfer_notifications WHERE user_id=$1', [user.id]);
    assert.equal(notifications.rowCount, 3);
  }
});

test('history pages are newest first, including equal times and an insert between pages', database, async t => {
  const { pool, customer } = await setup(t);
  const user = await customer('+77015111003');
  const service = createTransferService(pool);
  // Each pair has the same timestamp. The 25th and 26th entries straddle the page boundary.
  await pool.query(`WITH operations AS (
    INSERT INTO bank_operations(id,kind,actor_id,target_account_id,amount_minor,created_at)
    SELECT gen_random_uuid(),'manual_credit',$1,$2,n,timestamptz '2025-01-01' + ((n-1)/2)*interval '1 minute'
    FROM generate_series(1,50) n RETURNING *
  )
  INSERT INTO account_ledger(id,operation_id,account_id,direction,amount_minor,balance_after_minor,created_at)
  SELECT (left($3::text,24)||lpad(((amount_minor+19)%50)::text,12,'0'))::uuid,
    id,$2,'credit',amount_minor,amount_minor,created_at
  FROM operations`, [user.id, user.account, randomUUID()]);
  const first = await service.list(user.id);
  assert.equal(first.items.length, 25);
  assert.equal(first.items[0].amountMinor, 50);
  assert.equal(first.nextCursor, first.items.at(-1).id);
  const second = await customer('+77015111004');
  await service.create(second.id, { sourceAccountId: second.account, target: { type: 'phone', phone: user.phone },
    amountMinor: 51 }, 0, randomUUID());
  const next = await service.list(user.id, { cursor: first.nextCursor });
  assert.equal(next.nextCursor, null);
  assert.deepEqual([...first.items, ...next.items].map(row => row.amountMinor), Array.from({ length: 50 }, (_, i) => 50 - i));
  const refreshed = await service.list(user.id, { accountId: user.account, limit: 1 });
  assert.equal(refreshed.items[0].amountMinor, 51);
  assert.equal((await service.list(second.id, { cursor: first.nextCursor })).items.length, 0);
});
