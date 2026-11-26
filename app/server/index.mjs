import { createApp } from './app.mjs';
import { createDatabase } from './db.mjs';
import { isTestTurnstileSecret } from './security.mjs';
import { cleanupExpired } from './cleanup.mjs';

const { DATABASE_URL, CHALLENGE_SECRET, TURNSTILE_SECRET, TURNSTILE_HOSTNAME, ALLOWED_ORIGINS, NODE_ENV, PORT } = process.env;
if (!DATABASE_URL || !CHALLENGE_SECRET || !TURNSTILE_SECRET || !ALLOWED_ORIGINS) throw new Error('DATABASE_URL, CHALLENGE_SECRET, TURNSTILE_SECRET and ALLOWED_ORIGINS are required');
if (process.env.DEMO_MODE !== 'true') throw new Error('Only DEMO_MODE=true is supported: recovery codes are displayed to the user');
if (NODE_ENV === 'production' && (!TURNSTILE_HOSTNAME || isTestTurnstileSecret(TURNSTILE_SECRET))) throw new Error('A production hostname and non-test Turnstile secret are required');
const { pool, loadUser } = createDatabase(DATABASE_URL, { ssl: process.env.DATABASE_SSL === 'true' });
const app = createApp({ pool, loadUser, challengeSecret: CHALLENGE_SECRET, turnstileSecret: TURNSTILE_SECRET, turnstileHostname: TURNSTILE_HOSTNAME, allowedOrigins: ALLOWED_ORIGINS.split(',').map((x) => x.trim()).filter(Boolean), secureCookies: NODE_ENV === 'production' });
app.listen(Number(PORT || 3000), '0.0.0.0', () => console.log('ZUma Bank учебный сервер запущен'));
const cleanup = () => cleanupExpired(pool).catch(() => console.error(JSON.stringify({ code: 'CLEANUP_FAILED' })));
cleanup();
setInterval(cleanup, 60 * 60 * 1000).unref();
