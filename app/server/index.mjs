import { createApp } from './app.mjs';
import { createDatabase } from './db.mjs';
import { isTestTurnstileSecret } from './security.mjs';
import { cleanupExpired } from './cleanup.mjs';

const { DATABASE_URL, CHALLENGE_SECRET, TURNSTILE_SECRET, TURNSTILE_SITE_KEY, NODE_ENV, PORT } = process.env;
const onRender = process.env.RENDER === 'true';
const production = NODE_ENV === 'production';
const renderHostname = onRender ? process.env.RENDER_EXTERNAL_HOSTNAME : undefined;
const turnstileHostname = process.env.TURNSTILE_HOSTNAME || renderHostname;
const originList = process.env.ALLOWED_ORIGINS || (renderHostname && `https://${renderHostname}`);
const allowedOrigins = (originList || '').split(',').map((origin) => origin.trim()).filter(Boolean);
if (!DATABASE_URL || !CHALLENGE_SECRET || !TURNSTILE_SECRET || !allowedOrigins.length) throw new Error('Database, challenge secret, Turnstile secret and allowed origins are required');
if (process.env.DEMO_MODE !== 'true') throw new Error('Only DEMO_MODE=true is supported: recovery codes are displayed to the user');
if (production) {
  if (!process.env.MIGRATION_DATABASE_URL) throw new Error('A separate migration connection is required in production');
  if (!turnstileHostname || !TURNSTILE_SITE_KEY || /^[123]x0+[AB]{2}$/.test(TURNSTILE_SITE_KEY) || isTestTurnstileSecret(TURNSTILE_SECRET)) {
    throw new Error('A production hostname and non-test Turnstile site key and secret are required');
  }
  const origins = allowedOrigins.map((origin) => new URL(origin));
  if (origins.some((url, i) => url.protocol !== 'https:' || url.origin !== allowedOrigins[i]) ||
      !origins.some((url) => url.hostname === turnstileHostname)) {
    throw new Error('Use exact HTTPS origins and include the Turnstile hostname');
  }
}
const { pool, loadUser } = createDatabase(DATABASE_URL, { ssl: process.env.DATABASE_SSL === 'true' });
const app = createApp({
  pool, loadUser, challengeSecret: CHALLENGE_SECRET, turnstileSecret: TURNSTILE_SECRET,
  turnstileSiteKey: TURNSTILE_SITE_KEY, turnstileHostname, allowedOrigins, secureCookies: production,
});
if (onRender) {
  // The free web service accepts public traffic through Render's reverse proxy.
  app.set('trust proxy', 1);
  await import('./migrate.mjs');
}
if (production) {
  const { rows: [runtime] } = await pool.query(
    "SELECT has_table_privilege(current_user, 'developer_private.audit', 'SELECT') AS can_read",
  );
  if (runtime.can_read) throw new Error('The runtime role must not read the developer journal');
}
app.listen(Number(PORT || 3000), '0.0.0.0', () => console.log('ZUma Bank учебный сервер запущен'));
const cleanup = () => cleanupExpired(pool).catch(() => console.error(JSON.stringify({ code: 'CLEANUP_FAILED' })));
cleanup();
setInterval(cleanup, 60 * 60 * 1000).unref();
