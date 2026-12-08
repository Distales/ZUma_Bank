import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { calculateFee, createTransferService } from '../server/transfer-service.mjs';

test('transfer fee boundaries are calculated in integer tiyn', () => {
  assert.equal(calculateFee(10_000_000, 'phone'), 0);
  assert.equal(calculateFee(10_000_001, 'phone'), 15_000);
  assert.equal(calculateFee(50_000_000, 'phone'), 15_000);
  assert.equal(calculateFee(50_000_001, 'phone'), 100_000);
  assert.equal(calculateFee(60_000_000, 'phone'), 120_000);
  assert.equal(calculateFee(9_007_199_254_740_991, 'phone'), 18_014_398_509_482);
  assert.equal(calculateFee(9_007_199_254_740_991, 'own_account'), 0);
});

test(
  'concurrent transfers cannot overspend and same idempotency key replays once',
  {
    skip: !process.env.TEST_DATABASE_URL && 'Set TEST_DATABASE_URL to an isolated PostgreSQL database',
  },
  async (t) => {
    const adminPool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
    const schema = `person3_${randomUUID().replaceAll('-', '')}`;
    await adminPool.query(`CREATE SCHEMA "${schema}"`);
    const pool = new pg.Pool({
      connectionString: process.env.TEST_DATABASE_URL,
      options: `-c search_path=${schema},public`,
    });
    t.after(async () => {
      await pool.end();
      await adminPool.query(`DROP SCHEMA "${schema}" CASCADE`);
      await adminPool.end();
    });
    await pool.query(`CREATE TABLE users(id uuid PRIMARY KEY,phone varchar(12) UNIQUE NOT NULL,role text NOT NULL,blocked boolean NOT NULL DEFAULT false);
    CREATE TABLE accounts(id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES users(id),account_number text UNIQUE NOT NULL,
      currency char(3) NOT NULL DEFAULT 'KZT',balance_minor bigint NOT NULL,is_primary boolean NOT NULL,status text NOT NULL DEFAULT 'active',created_at timestamptz NOT NULL DEFAULT now());`);
    const migration = await readFile(new URL('../server/migrations/003_transfers.sql', import.meta.url), 'utf8');
    await pool.query(migration);
    const sender = randomUUID(),
      receiver = randomUUID(),
      source = randomUUID(),
      target = randomUUID();
    await pool.query("INSERT INTO users(id,phone,role) VALUES($1,$2,'client'),($3,$4,'client')", [
      sender,
      '+77010000001',
      receiver,
      '+77010000002',
    ]);
    await pool.query(
      'INSERT INTO accounts(id,user_id,account_number,balance_minor,is_primary) VALUES($1,$2,$3,100000000,true),($4,$5,$6,0,true)',
      [source, sender, 'TEST-SOURCE', target, receiver, 'TEST-TARGET'],
    );
    const service = createTransferService(pool);
    const draft = {
      sourceAccountId: source,
      target: { type: 'phone', phone: '+77010000002' },
      amountMinor: 60_000_000,
    };
    const expectedFeeMinor = 120_000;
    const outcomes = await Promise.allSettled([
      service.create(sender, draft, expectedFeeMinor, randomUUID()),
      service.create(sender, draft, expectedFeeMinor, randomUUID()),
    ]);
    assert.equal(outcomes.filter((x) => x.status === 'fulfilled').length, 1);
    assert.equal(outcomes.filter((x) => x.status === 'rejected' && x.reason.code === 'INSUFFICIENT_FUNDS').length, 1);
    const balances = await pool.query('SELECT id,balance_minor FROM accounts WHERE id=ANY($1::uuid[])', [
      [source, target],
    ]);
    assert.equal(Number(balances.rows.find((x) => x.id === source).balance_minor), 39_880_000);
    assert.equal(Number(balances.rows.find((x) => x.id === target).balance_minor), 60_000_000);
    const key = randomUUID(),
      small = { ...draft, amountMinor: 1_000_000 };
    const first = await service.create(sender, small, 0, key);
    const replay = await service.create(sender, small, 0, key);
    assert.equal(replay.id, first.id);
    await assert.rejects(service.create(sender, { ...small, amountMinor: 2_000_000 }, 0, key), {
      code: 'IDEMPOTENCY_CONFLICT',
    });
    const changed = await pool.query('SELECT balance_minor FROM accounts WHERE id=$1', [source]);
    assert.equal(Number(changed.rows[0].balance_minor), 38_880_000);
    const ownTarget = randomUUID();
    await pool.query(
      "INSERT INTO accounts(id,user_id,account_number,balance_minor,is_primary) VALUES($1,$2,'TEST-OWN',0,false)",
      [ownTarget, sender],
    );
    const ownDraft = {
      sourceAccountId: source,
      target: { type: 'own_account', accountId: ownTarget },
      amountMinor: 12_000_000,
    };
    assert.equal((await service.quote(sender, ownDraft)).feeMinor, 0);
    const ownKey = randomUUID();
    const sameOperation = await Promise.all([
      service.create(sender, ownDraft, 0, ownKey),
      service.create(sender, ownDraft, 0, ownKey),
    ]);
    assert.equal(sameOperation[0].id, sameOperation[1].id);
    const ledger = await service.list(sender, { accountId: ownTarget });
    assert.equal(ledger.items.length, 1);
    assert.equal(ledger.items[0].balanceAfterMinor, 12_000_000);
    await assert.rejects(service.list(receiver, { accountId: ownTarget }), { code: 'ACCOUNT_NOT_FOUND' });
  },
);
