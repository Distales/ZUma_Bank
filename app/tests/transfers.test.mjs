import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { applyMigrations, loadMigrations } from '../server/migrations.mjs';
import { calculateFee, createTransferService, executeAdminMoneyAction, recordInitialGrant } from '../server/transfer-service.mjs';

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
    const setup = await pool.connect();
    const migrations = await loadMigrations(new URL('../server/migrations/', import.meta.url));
    try {
      await setup.query('BEGIN');
      await setup.query('CREATE TABLE schema_migrations (version text PRIMARY KEY, checksum char(64) NOT NULL)');
      await applyMigrations(setup, migrations.filter(migration => Number(migration.version.slice(0, 3)) <= 6));
      await setup.query('COMMIT');
    } finally {
      setup.release();
    }
    const sender = randomUUID(),
      receiver = randomUUID(),
      source = randomUUID(),
      target = randomUUID();
    await pool.query(`INSERT INTO users(id,phone,username,first_name,last_name,password_hash)
      VALUES($1,$2,'test_sender','Demo','Sender','unused'),($3,$4,'test_receiver','Demo','Receiver','unused')`, [
      sender,
      '+77010000001',
      receiver,
      '+77010000002',
    ]);
    await pool.query(
      'INSERT INTO accounts(id,user_id,account_number,balance_minor,is_primary) VALUES($1,$2,$3,100000000,true),($4,$5,$6,0,true)',
      [source, sender, 'KZ-TEST-4321', target, receiver, 'KZ-TEST-8765'],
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
    const upgrade = await pool.connect();
    try {
      await upgrade.query('BEGIN');
      await applyMigrations(upgrade, migrations.filter(migration => Number(migration.version.slice(0, 3)) <= 7));
      await upgrade.query('COMMIT');
    } finally {
      upgrade.release();
    }
    const [outgoing] = (await service.list(sender)).items;
    const [incoming] = (await service.list(receiver)).items;
    const parties = { senderName: 'Demo Sender', recipientName: 'Demo Receiver', sourceAccountLast4: '4321', targetAccountLast4: '8765' };
    assert.deepEqual(outgoing.receipt, { direction: 'outgoing', ...parties, feeMinor: 120_000 });
    assert.deepEqual(incoming.receipt, { direction: 'incoming', ...parties, feeMinor: 120_000 });
    assert.equal(incoming.feeMinor, 0);
    assert.equal(incoming.amountMinor, 60_000_000);
    assert.equal(incoming.status, 'completed');
    assert.ok(Number.isFinite(Date.parse(incoming.createdAt)));
    assert.equal(JSON.stringify(incoming).includes(source), false);
    assert.equal(JSON.stringify(incoming).includes('KZ-TEST-4321'), false);
    const key = randomUUID(),
      small = { ...draft, amountMinor: 1_000_000 };
    const first = await service.create(sender, small, 0, key);
    const replay = await service.create(sender, small, 0, key);
    assert.equal(replay.id, first.id);
    await pool.query("UPDATE users SET first_name='Changed' WHERE id=$1", [sender]);
    assert.deepEqual((await service.list(receiver)).items.find(entry => entry.operationId === first.id).receipt,
      { direction: 'incoming', ...parties, feeMinor: 0 });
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
    assert.equal(ledger.items[0].receipt.direction, 'own_account');
    assert.equal(ledger.items[0].receipt.senderName, 'Changed Sender');
    assert.equal(ledger.items[0].receipt.recipientName, 'Changed Sender');
    await assert.rejects(service.list(receiver, { accountId: ownTarget }), { code: 'ACCOUNT_NOT_FOUND' });

    const admin = randomUUID();
    await pool.query(`INSERT INTO users(id,phone,username,first_name,last_name,password_hash,role)
      VALUES($1,'+77010000004','test_admin','Staff','QA','unused','admin')`, [admin]);
    const grant = randomUUID(), deposit = randomUUID(), withdrawal = randomUUID();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await recordInitialGrant(client, { id: grant, userId: receiver, accountId: target, amountMinor: 100 });
      await executeAdminMoneyAction(client, { type: 'credit_account', accountId: target, amountMinor: 100 }, { operationId: deposit, actorId: admin });
      await executeAdminMoneyAction(client, { type: 'debit_account', accountId: target, amountMinor: 50 }, { operationId: withdrawal, actorId: admin });
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    const recipientHistory = (await service.list(receiver)).items;
    const receipt = id => recipientHistory.find(entry => entry.operationId === id).receipt;
    const credit = { direction: 'credit', senderName: null, recipientName: 'Demo Receiver', sourceAccountLast4: null, targetAccountLast4: '8765', feeMinor: 0 };
    assert.deepEqual(receipt(grant), credit);
    assert.deepEqual(receipt(deposit), credit);
    assert.deepEqual(receipt(withdrawal), { direction: 'debit', senderName: 'Demo Receiver', recipientName: null, sourceAccountLast4: '8765', targetAccountLast4: null, feeMinor: 0 });

    await t.test('retry only aborted deadlocks, roll back partial writes and stop at three attempts', async () => {
      // A sequence survives rollback. This trigger belongs only to the disposable test schema.
      await pool.query(`
        CREATE SEQUENCE debit_attempts;
        CREATE FUNCTION interrupt_posting() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF nextval('debit_attempts') = 1 OR NEW.amount_minor = 200 THEN
            RAISE EXCEPTION 'test rollback' USING ERRCODE='40P01';
          ELSIF NEW.amount_minor = 300 THEN
            RAISE EXCEPTION 'non-retryable' USING ERRCODE='23514';
          END IF;
          RETURN NEW;
        END;
        $$;
        CREATE TRIGGER interrupt_posting BEFORE INSERT ON account_ledger
          FOR EACH ROW WHEN (NEW.direction='debit') EXECUTE FUNCTION interrupt_posting();
      `);
      const attempts = async () => Number((await pool.query('SELECT last_value FROM debit_attempts')).rows[0].last_value);
      const balance = async () => Number((await pool.query('SELECT balance_minor FROM accounts WHERE id=$1', [source])).rows[0].balance_minor);
      const before = await balance();
      const send = amountMinor => service.create(sender, { ...small, amountMinor }, 0, randomUUID());
      await send(100);
      assert.equal(await attempts(), 2);
      await assert.rejects(send(200), { code: '40P01' });
      assert.equal(await attempts(), 5);
      await assert.rejects(send(300), { code: '23514' });
      assert.equal(await attempts(), 6);
      assert.equal(await balance(), before - 100);
    });
  },
);
