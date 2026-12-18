import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { calculateProduct, productCatalog, productDate, productTerms } from '../server/product-calculations.mjs';
import { createApp } from '../server/app.mjs';
import { createDatabase } from '../server/db.mjs';
import { applyMigrations } from '../server/migrations.mjs';
import { isolatedMigrations } from './isolated-migrations.mjs';

const credit = { kind: 'credit', amountMinor: 120_000_000, termMonths: 12, repaymentMethod: 'annuity' };
const mortgage = { kind: 'mortgage', amountMinor: 3_000_000_000, downPaymentMinor: 600_000_000, termMonths: 180, repaymentMethod: 'equal-principal' };
const deposit = { kind: 'deposit', amountMinor: 100_000_000, termMonths: 6 };

function calculate(input, startDate = '2026-12-09', asOfDate = startDate) {
  const { terms, rate } = productTerms(input);
  return calculateProduct(terms, rate, startDate, asOfDate);
}

test('Halyk credit uses the published nominal rate and accepts the exact principal limit', () => {
  const { rate } = productTerms(credit);
  assert.deepEqual(rate.source, {
    bank: 'Halyk Bank',
    product: 'Кредит без залога',
    url: 'https://halykbank.kz/credit/bez-zaloga',
    checkedOn: '2026-12-12',
  });
  assert.deepEqual(rate.publishedRateBps, [1750, 3300]);
  assert.deepEqual(rate.publishedEffectiveBps, [2870, 4589]);
  assert.equal(rate.nominalBps, 1750);
  assert.equal(calculate(credit).schedule[0].interestMinor, 1_750_000);

  const limit = 950_000_000;
  assert.equal(calculate({ ...credit, amountMinor: limit }).principalMinor, limit);
  assert.throws(() => productTerms({ ...credit, amountMinor: limit + 1 }), { code: 'VALIDATION_FAILED' });
});

test('mortgage and deposit quotes retain their own rates and source dates', () => {
  assert.deepEqual(productCatalog.find(product => product.kind === 'mortgage').publishedRateBps, [2055, 2185]);
  for (const input of [mortgage, deposit]) {
    const { rate } = productTerms(input);
    assert.match(rate.source.url, /^https:\/\//);
    assert.equal(rate.source.checkedOn, '2026-12-09');
  }
  for (const [termMonths, nominalBps, effectiveBps] of [[6, 1432, 1530], [12, 1406, 1500]]) {
    const { rate } = productTerms({ ...deposit, termMonths });
    assert.equal(rate.nominalBps, nominalBps);
    assert.deepEqual(rate.publishedEffectiveBps, [effectiveBps, effectiveBps]);
  }
});

test('only valid simulator terms may be saved or calculated', () => {
  for (const invalid of [
    { ...credit, amountMinor: '120000000' },
    { ...credit, amountMinor: 1 },
    { ...credit, termMonths: 61 },
    { ...credit, repaymentMethod: undefined },
    { ...credit, nominalBps: 0 },
    { ...mortgage, downPaymentMinor: mortgage.downPaymentMinor - 1 },
    { ...mortgage, downPaymentMinor: mortgage.amountMinor },
    { ...deposit, termMonths: 7 },
    { ...deposit, repaymentMethod: 'annuity' },
    [],
    null,
  ]) assert.throws(() => productTerms(invalid), { code: 'VALIDATION_FAILED' });
});

test('annuity and equal principal schedules account for every tiyn', () => {
  // Фиксируем условия для проверки округления независимо от обновлений каталога.
  const start = '2026-12-09';
  const fixedRate = { nominalBps: 1400 };
  const annuity = calculateProduct(credit, fixedRate, start);
  const equal = calculateProduct({ ...credit, repaymentMethod: 'equal-principal' }, fixedRate, start);
  const mortgageQuote = calculateProduct(mortgage, { nominalBps: 2055 }, start);
  assert.equal(mortgageQuote.principalMinor, 2_400_000_000);
  assert.equal(mortgageQuote.schedule.length, 180);
  assert.equal(annuity.interestMinor, 9_293_448);
  assert.deepEqual(annuity.schedule.map(row => row.amountMinor), Array(12).fill(10_774_454));
  assert.deepEqual(equal.schedule.map(row => row.principalMinor), Array(12).fill(10_000_000));
  assert.deepEqual(equal.schedule.map(row => row.interestMinor), [
    1_400_000, 1_283_333, 1_166_667, 1_050_000, 933_333, 816_667,
    700_000, 583_333, 466_667, 350_000, 233_333, 116_667,
  ]);
  assert.equal(equal.interestMinor, 9_100_000);
  assert.ok(equal.schedule[0].amountMinor > equal.schedule.at(-1).amountMinor);
  assert.ok(equal.interestMinor < annuity.interestMinor);
  for (const result of [annuity, equal, mortgageQuote]) {
    let remaining = result.principalMinor;
    for (const row of result.schedule) {
      remaining -= row.principalMinor;
      assert.equal(row.balanceMinor, remaining);
      assert.equal(row.amountMinor, row.principalMinor + row.interestMinor);
    }
    assert.equal(result.schedule.at(-1).balanceMinor, 0);
    assert.equal(result.schedule.reduce((total, row) => total + row.principalMinor, 0), result.principalMinor);
    assert.equal(result.schedule.reduce((total, row) => total + row.interestMinor, 0), result.interestMinor);
    assert.equal(result.schedule.reduce((total, row) => total + row.amountMinor, 0), result.totalMinor);
    assert.equal(result.totalMinor, result.principalMinor + result.interestMinor);
  }
});

test('calendar dates preserve the original day and accrue to maturity in Kazakhstan', () => {
  const start = productDate(new Date('2027-01-30T21:00:00Z'));
  assert.equal(start, '2027-01-31');
  assert.deepEqual(calculate(credit, start).schedule.slice(0, 3).map(row => row.date),
    ['2027-02-28', '2027-03-31', '2027-04-30']);
  const opening = calculate(deposit, start);
  const partial = calculate(deposit, start, '2027-02-14');
  const afterMonth = calculate(deposit, start, '2027-02-28');
  const mature = calculate(deposit, start, '2027-07-31');
  assert.equal(opening.accruedInterestMinor, 0);
  assert.equal(opening.maturityDate, '2027-07-31');
  assert.equal(partial.accruedInterestMinor, Math.round(afterMonth.accruedInterestMinor / 2));
  assert.equal(afterMonth.accruedInterestMinor, 1_193_333);
  assert.ok(Math.abs(mature.totalMinor - Math.round(deposit.amountMinor * (1 + 0.1432 / 12) ** 6)) < 4);
  assert.equal(mature.accruedInterestMinor, mature.interestMinor);
  assert.equal(mature.status, 'matured');
  assert.deepEqual(calculate(deposit, start, '2027-08-31'), mature);
});

const databaseUrl = process.env.TEST_DATABASE_URL;
test('signed-in clients save, retry and privately retrieve applications on PostgreSQL', { skip: !databaseUrl }, async () => {
  const { pool } = createDatabase(databaseUrl);
  const schema = `products_${randomUUID().replaceAll('-', '')}`;
  await pool.query(`CREATE SCHEMA ${schema}`);
  const scopedUrl = new URL(databaseUrl);
  scopedUrl.searchParams.set('options', `-c search_path=${schema}`);
  const { pool: scoped, loadUser } = createDatabase(scopedUrl.href);
  let server;
  try {
    const migrations = await isolatedMigrations(schema);
    await scoped.query('CREATE TABLE schema_migrations(version text PRIMARY KEY, checksum char(64) NOT NULL)');
    await applyMigrations(scoped, migrations);
    const cookies = [];
    const clientIds = [];
    for (const [i, role] of ['client', 'client', 'admin'].entries()) {
      const id = randomUUID();
      clientIds.push(id);
      await scoped.query(`INSERT INTO users(id, first_name, last_name, username, phone, password_hash, role)
        VALUES($1, 'Test', 'Product', $2, $3, 'unused', $4)`, [id, `products_${i}`, `+7701000123${i}`, role]);
      const token = randomBytes(32).toString('base64url');
      await scoped.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')",
        [createHash('sha256').update(token).digest('hex'), id]);
      cookies.push(`zuma_session=${token}`);
    }
    const origin = 'http://localhost:5173';
    const app = createApp({ pool: scoped, loadUser, challengeSecret: 'x'.repeat(32), turnstileSecret: 'test-only', allowedOrigins: [origin], secureCookies: false });
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    async function call(path, { cookie = cookies[0], body, key } = {}) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/products${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { origin, cookie, ...(body && { 'content-type': 'application/json' }), ...(key && { 'idempotency-key': key }) },
        body: body && JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    }
    assert.equal((await call('/catalog', { cookie: '' })).status, 401);
    assert.equal((await call('/catalog', { cookie: cookies[2] })).status, 403);
    assert.equal((await call('/catalog')).body.items.length, 3);
    assert.equal((await call('/quote', { body: credit })).body.schedule.length, 12);
    assert.equal((await call('/applications', { body: credit })).status, 422);
    assert.equal((await call('/applications')).body.items.length, 0);
    const key = randomUUID();
    const [first, retried] = await Promise.all([call('/applications', { body: credit, key }), call('/applications', { body: credit, key })]);
    assert.equal(first.status, 201);
    assert.deepEqual(retried, first);
    assert.equal((await call('/applications', { body: { ...credit, termMonths: 24 }, key })).status, 409);
    assert.deepEqual((await call(`/applications/${first.body.id}`)).body, first.body);
    assert.equal((await call(`/applications/${first.body.id}`, { cookie: cookies[1] })).status, 404);
    assert.equal((await call('/applications', { cookie: cookies[1] })).body.items.length, 0);
    assert.equal((await call('/applications', { cookie: cookies[1], body: deposit, key })).status, 201);
    for (let i = 0; i < 20; i++) {
      const response = await call('/applications', { body: i % 2 ? mortgage : deposit, key: randomUUID() });
      assert.equal(response.status, 201);
    }
    const page = await call('/applications');
    assert.equal(page.body.items.length, 20);
    assert.ok(page.body.items.every(item => !Object.hasOwn(item, 'schedule')));
    assert.equal((await call(`/applications?before=${page.body.nextCursor}`)).body.items.length, 1);
    assert.equal((await call(`/applications?before=${page.body.nextCursor}`, { cookie: cookies[1] })).body.items.length, 0);
    assert.equal((await scoped.query('SELECT count(*) FROM accounts')).rows[0].count, '0');
    assert.equal((await scoped.query('SELECT count(*) FROM account_ledger')).rows[0].count, '0');
    await scoped.query('DELETE FROM users WHERE id=$1', [clientIds[0]]);
    assert.equal((await scoped.query('SELECT count(*) FROM learning_product_applications')).rows[0].count, '1');
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await scoped.end();
    await pool.query(`DROP SCHEMA ${schema}, ${schema}_admin, ${schema}_private CASCADE`);
    await pool.end();
  }
});
