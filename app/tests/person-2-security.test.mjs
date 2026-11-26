import assert from 'node:assert/strict';
import test from 'node:test';
import { challengeHash, isAllowedOrigin, isTestTurnstileSecret, matchesChallenge, newDemoCode, newSessionToken, sessionHash, verifyTurnstile } from '../server/security.mjs';

const secret = 'x'.repeat(32);

test('session identifiers are random and only their hashes need storage', () => {
  const token = newSessionToken();
  assert.notEqual(token, newSessionToken());
  assert.match(sessionHash(token), /^[a-f0-9]{64}$/);
});

test('demo challenge uses six digits and is bound to challenge ID and secret', () => {
  const code = newDemoCode();
  assert.match(code, /^\d{6}$/);
  const digest = challengeHash(secret, 'first', code);
  assert.equal(matchesChallenge(secret, 'first', code, digest), true);
  assert.equal(matchesChallenge(secret, 'second', code, digest), false);
  assert.equal(matchesChallenge(secret, 'first', code, 'invalid'), false);
  assert.throws(() => challengeHash('short', 'first', code));
});

test('Turnstile checks server response and hostname, and fails closed on errors', async () => {
  let request;
  const ok = async (url, options) => {
    request = { url, options };
    return { ok: true, json: async () => ({ success: true, hostname: 'example.test' }) };
  };
  assert.equal(await verifyTurnstile({ secret, token: 'token', expectedHostname: 'example.test', fetchImpl: ok }), true);
  assert.equal(request.options.body.get('response'), 'token');
  assert.equal(await verifyTurnstile({ secret, token: 'token', expectedHostname: 'other.test', fetchImpl: ok }), false);
  await assert.rejects(verifyTurnstile({ secret, token: 'token', fetchImpl: async () => { throw new Error('offline'); } }), /TURNSTILE_UNAVAILABLE/);
});

test('origin must match an explicit trusted origin', () => {
  assert.equal(isAllowedOrigin('https://example.test', ['https://example.test']), true);
  assert.equal(isAllowedOrigin('https://example.test.attacker.test', ['https://example.test']), false);
  assert.equal(isAllowedOrigin(undefined, ['https://example.test']), false);
});

test('official Turnstile testing keys are not production credentials', () => {
  assert.equal(isTestTurnstileSecret('1x0000000000000000000000000000000AA'), true);
  assert.equal(isTestTurnstileSecret('3x0000000000000000000000000000000AA'), true);
  assert.equal(isTestTurnstileSecret('different-secret'), false);
});
