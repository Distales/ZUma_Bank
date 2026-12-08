import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export function newSessionToken() {
  return randomBytes(32).toString('base64url');
}

export function sessionHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function newDemoCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

// The ID binds a code to its challenge, preventing hash reuse across challenges.
export function challengeHash(secret, id, code) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) {
    throw new Error('CHALLENGE_SECRET must contain at least 32 bytes');
  }
  return createHmac('sha256', secret).update(`${id}:${code}`).digest('hex');
}

export function matchesChallenge(secret, id, code, expected) {
  if (!/^[a-f0-9]{64}$/.test(expected ?? '')) return false;
  const actual = Buffer.from(challengeHash(secret, id, code), 'hex');
  return timingSafeEqual(actual, Buffer.from(expected, 'hex'));
}

// This validates a token at Cloudflare, never by looking at the client response.
export async function verifyTurnstile({ secret, token, remoteIp, expectedHostname, fetchImpl = fetch }) {
  if (!secret) throw new Error('TURNSTILE_UNAVAILABLE');
  const data = new URLSearchParams({ secret, response: token });
  if (remoteIp) data.set('remoteip', remoteIp);
  let response;
  try {
    response = await fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', body: data, signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error('upstream');
    const result = await response.json();
    return result.success === true && (!expectedHostname || result.hostname === expectedHostname);
  } catch {
    throw new Error('TURNSTILE_UNAVAILABLE');
  }
}

export function isAllowedOrigin(origin, allowedOrigins) {
  return typeof origin === 'string' && allowedOrigins.includes(origin);
}

export function isTestTurnstileSecret(secret) {
  return /^[123]x0{31}AA$/.test(secret ?? '');
}
