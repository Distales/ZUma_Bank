import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.mjs';

const pool = {
  async query(sql) {
    if (sql.includes('auth_rate_limits')) return { rows: [{ attempts: 1 }] };
    if (sql.includes('FROM sessions')) return { rowCount: 0, rows: [] };
    throw new Error(`Unexpected SQL in test: ${sql}`);
  },
};

async function withServer(fn, verifier = async () => false, options = {}) {
  const app = createApp({ pool, challengeSecret: 'x'.repeat(32), turnstileSecret: 'test-secret', allowedOrigins: ['http://localhost:5173'], secureCookies: false, turnstileVerifier: verifier, ...options });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  try { await fn(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise((resolve, reject) => server.close((e) => e ? reject(e) : resolve())); }
}

test('serves the compiled frontend, deep links and public site key on the API origin', async (t) => {
  const frontendDir = await mkdtemp(join(tmpdir(), 'zuma-frontend-'));
  t.after(() => rm(frontendDir, { recursive: true, force: true }));
  await writeFile(join(frontendDir, 'index.html'), '<html><head><link rel="canonical" href="https://zuma-bank.onrender.com/"></head><body>Vue</body></html>');
  await writeFile(join(frontendDir, 'team.html'), '<h1>Team</h1>');
  await withServer(async (base) => {
    for (const path of ['/', '/index.html', '/register', '/admin/requests']) {
      const response = await fetch(base + path);
      assert.equal(response.status, 200);
      const html = await response.text();
      const publicHome = path === '/' || path === '/index.html';
      assert.match(html, /<meta name="zuma-turnstile-site-key" content="public-site-key">/);
      assert.equal(html.includes('rel="canonical"'), publicHome);
      assert.equal(response.headers.get('x-robots-tag'), publicHome ? null : 'noindex');
    }
    assert.equal(await (await fetch(base + '/team.html')).text(), '<h1>Team</h1>');
    assert.equal((await fetch(base + '/assets/missing.webp')).status, 404);
    assert.equal((await fetch(base + '/api/missing')).status, 404);
    assert.deepEqual(await (await fetch(base + '/healthz')).json(), { status: 'ok' });
  }, undefined, { frontendDir, turnstileSiteKey: 'public-site-key' });
});

test('implemented client APIs require a session and unknown routes return JSON errors', async () => {
  await withServer(async (base) => {
    for (const [path, status, code] of [
      ['/api/v1/transactions', 401, 'SESSION_REQUIRED'],
      ['/api/v1/recipients', 401, 'SESSION_REQUIRED'],
      ['/api/v1/admin/requests', 501, 'FEATURE_UNAVAILABLE'],
      ['/api/v1/unknown', 404, 'ENDPOINT_NOT_FOUND'],
    ]) {
      const response = await fetch(base + path);
      assert.equal(response.status, status);
      assert.match(response.headers.get('content-type'), /application\/json/);
      const payload = await response.json();
      assert.equal(payload.error.code, code);
      assert.equal(typeof payload.error.requestId, 'string');
    }
  });
});

test('protected API and server-rendered page refuse missing session', async () => {
  await withServer(async (base) => {
    for (const path of ['/api/v1/me', '/api/v1/accounts', '/account-summary']) {
      const r = await fetch(base + path);
      assert.equal(r.status, 401);
      assert.equal((await r.json()).error.code, 'SESSION_REQUIRED');
    }
  });
});

test('mutation rejects untrusted origin before validating body', async () => {
  await withServer(async (base) => {
    const r = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { origin: 'https://attacker.test', 'content-type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 403);
    assert.equal((await r.json()).error.code, 'INVALID_ORIGIN');
  });
});

test('registration requires real server-side Turnstile success', async () => {
  await withServer(async (base) => {
    const body = { firstName: 'Test', lastName: 'Demo', username: 'test_demo', phone: '+77010000001', password: 'sample-password', turnstileToken: 'bad' };
    const r = await fetch(`${base}/api/v1/auth/register/start`, { method: 'POST', headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal(r.status, 422);
    assert.equal((await r.json()).error.code, 'TURNSTILE_FAILED');
    assert.equal(r.headers.get('cache-control'), 'no-store');
  });
});

test('registration rejects invalid contract fields and oversized UTF-8 passwords', async () => {
  await withServer(async (base) => {
    const valid = { firstName: 'Test', lastName: 'Demo', username: 'test_demo', phone: '+77010000001', password: 'sample-password', turnstileToken: 'verified' };
    const invalid = [
      { username: 'ab' },
      { password: '😀'.repeat(4) },
      { password: '😀'.repeat(19) }, // 76 UTF-8 bytes despite only 19 code points
      { phone: '+79991234567' },
    ];
    for (const change of invalid) {
      const r = await fetch(`${base}/api/v1/auth/register/start`, { method: 'POST', headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' }, body: JSON.stringify({ ...valid, ...change }) });
      assert.equal(r.status, 422);
      assert.equal((await r.json()).error.code, 'VALIDATION_FAILED');
    }
  }, async () => true);
});
