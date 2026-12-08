import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createApp } from '../server/app.mjs';

test('isolated JWT lesson verifies a signed token, expiry and separation from bank sessions', async t => {
  const origin = 'http://localhost:5173';
  let now = Date.UTC(2026, 11, 8, 12);
  const server = createApp({
    pool: {}, allowedOrigins: [origin], challengeSecret: 'jwt-demo-test-secret-with-at-least-32-bytes',
    turnstileSecret: 'unused', jwtClock: () => now,
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const issue = await fetch(base + '/api/learning/jwt/token', { method: 'POST', headers: { Origin: origin } });
  assert.equal(issue.status, 201);
  assert.equal(issue.headers.get('x-content-type-options'), 'nosniff');
  const { token, expiresIn } = await issue.json();
  assert.equal(expiresIn, 120);
  const authorization = { Authorization: 'Bearer ' + token };
  const resource = () => fetch(base + '/api/learning/jwt/profile', { headers: authorization });
  const profile = await resource();
  assert.equal(profile.status, 200);
  assert.equal((await profile.json()).subject, 'sample-client');
  assert.equal((await fetch(base + '/api/v1/me', { headers: authorization })).status, 401);
  assert.equal((await fetch(base + '/api/learning/jwt/profile')).status, 401);
  now += 120_000;
  assert.equal((await resource()).status, 401);
});
