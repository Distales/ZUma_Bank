import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { deflateSync, crc32 } from 'node:zlib';
import pg from 'pg';
import { createApp } from '../server/app.mjs';
import { newSessionToken, sessionHash } from '../server/security.mjs';

function avatar(red) {
  function chunk(name, data = Buffer.alloc(0)) {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const content = Buffer.concat([Buffer.from(name), data]);
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(crc32(content));
    return Buffer.concat([length, content, checksum]);
  }
  const header = Buffer.from([0, 0, 0, 192, 0, 0, 0, 192, 8, 2, 0, 0, 0]);
  const row = Buffer.alloc(577);
  for (let index = 1; index < row.length; index += 3) row[index] = red;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(Array(192).fill(row)))), chunk('IEND')]);
}

test('goals and avatars remain private to the authenticated account', {
  skip: !process.env.TEST_DATABASE_URL && 'Needs a disposable migrated test database',
}, async t => {
  const owner = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
  const runtime = new pg.Pool({ connectionString: process.env.TEST_RUNTIME_DATABASE_URL ?? process.env.TEST_DATABASE_URL });
  t.after(() => Promise.all([owner.end(), runtime.end()]));
  async function seed(phone, role = 'client') {
    const id = randomUUID();
    const token = newSessionToken();
    await owner.query("INSERT INTO users(id,first_name,last_name,username,phone,password_hash,role) VALUES($1,'Test','User',$2,$3,'unused',$4)",
      [id, 'profile_' + id.slice(0, 8), phone, role]);
    await owner.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 hour')", [sessionHash(token), id]);
    return 'zuma_session=' + token;
  }
  const client = await seed('+77700000601');
  const otherClient = await seed('+77700000602');
  const admin = await seed('+77700000603', 'admin');
  const origin = 'http://localhost';
  const server = createApp({ pool: runtime, challengeSecret: 'local test challenge secret with more than 32 bytes',
    turnstileSecret: 'unused', allowedOrigins: [origin], secureCookies: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  function call(path, cookie, method = 'GET', body, type = 'application/json') {
    const headers = { origin };
    if (cookie) headers.cookie = cookie;
    if (body) headers['content-type'] = type;
    return fetch(base + '/api/v1' + path, { method, headers, body: type === 'application/json' ? JSON.stringify(body) : body });
  }

  assert.equal((await call('/goals')).status, 401);
  assert.equal((await call('/goals', admin)).status, 403);
  assert.equal((await call('/goals', client, 'POST', { title: ' ' })).status, 422);
  const created = await call('/goals', client, 'POST', { title: 'Study' });
  assert.equal(created.status, 201);
  const goal = await created.json();
  assert.equal((await call('/goals/' + goal.id, otherClient, 'PATCH', { completed: true })).status, 404);
  assert.equal((await call('/goals/' + goal.id, client, 'PATCH', { completed: true })).status, 200);
  assert.deepEqual((await (await call('/goals', client)).json()).items, [{ ...goal, completed: true }]);
  assert.deepEqual((await (await call('/goals', otherClient)).json()).items, []);
  assert.equal((await call('/goals/' + goal.id, client, 'DELETE')).status, 204);
  assert.equal((await call('/me/avatar')).status, 401);
  const first = avatar(220);
  const replacement = avatar(60);
  assert.equal((await call('/me/avatar', client, 'PUT', Buffer.from('invalid'), 'image/png')).status, 422);
  for (const image of [first, replacement]) {
    assert.equal((await call('/me/avatar', client, 'PUT', image, 'image/png')).status, 204);
    const result = await call('/me/avatar', client);
    assert.equal(result.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await result.arrayBuffer()), image);
  }
  assert.equal((await call('/me/avatar', otherClient)).status, 204);
});
