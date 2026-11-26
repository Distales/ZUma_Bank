import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import bcrypt from 'bcryptjs';
import { createApp } from '../server/app.mjs';
import { createDatabase } from '../server/db.mjs';
import { resolveActor } from '../server/admin-adapters.mjs';
import { createAdminRouter } from '../server/admin/router.mjs';
import { createAdminService } from '../server/admin/service.mjs';
import { createPgAdminStore } from '../server/admin/pg-store.mjs';

const databaseUrl = process.env.TEST_DATABASE_URL;

test('admin router uses verified sessions and current database roles', { skip: !databaseUrl }, async () => {
  const { pool, loadUser } = createDatabase(databaseUrl);
  const schema = await readFile(new URL('../server/admin/schema.sql', import.meta.url), 'utf8');
  await pool.query(schema);
  const unavailable = async () => { throw new Error('Action adapters are not part of this test'); };
  const service = createAdminService({ store: createPgAdminStore(pool), resolveActor, validateTarget: unavailable, executeAction: unavailable, createAdministrator: unavailable });
  const origin = 'http://localhost:5173';
  const adminRouter = createAdminRouter({ service, allowedOrigins: [origin] });
  const app = createApp({ pool, loadUser, adminRouter, challengeSecret: 'x'.repeat(32), turnstileSecret: 'test-only', allowedOrigins: [origin], secureCookies: false });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const userId = randomUUID();
  const username = `admin_${userId.replaceAll('-', '').slice(0, 12)}`;
  const password = 'test-admin-password';
  try {
    await pool.query('INSERT INTO users(id,first_name,last_name,username,phone,password_hash,role) VALUES($1,$2,$3,$4,$5,$6,$7)', [userId, 'Test', 'Admin', username, '+77010000099', await bcrypt.hash(password, 12), 'admin']);
    let response = await fetch(`${base}/admin/requests`);
    assert.equal(response.status, 401);
    response = await fetch(`${base}/auth/login`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ identifier: username, password }) });
    assert.equal(response.status, 200);
    const cookie = response.headers.get('set-cookie').split(';')[0];
    response = await fetch(`${base}/admin/requests`, { headers: { cookie } });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { items: [], nextCursor: null });
    await pool.query("UPDATE users SET role='client' WHERE id=$1", [userId]);
    response = await fetch(`${base}/admin/requests`, { headers: { cookie } });
    assert.equal(response.status, 403);
    await pool.query('UPDATE users SET blocked=true WHERE id=$1', [userId]);
    response = await fetch(`${base}/admin/requests`, { headers: { cookie } });
    assert.equal(response.status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }
});
