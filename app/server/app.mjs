import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { createAuthService, ServiceError } from './auth-service.mjs';
import { createAccountService } from './account-service.mjs';
import { isAllowedOrigin, verifyTurnstile } from './security.mjs';
import { createAuthController } from './controllers/auth-controller.mjs';
import { createAccountController } from './controllers/account-controller.mjs';
import { createApiRouter } from './routes/api.mjs';

const spec = JSON.parse(readFileSync(new URL('../../docs/openapi.json', import.meta.url)));
const declaredRoutes = Object.entries(spec.paths).map(([path, operations]) => ({
  pattern: new RegExp(`^${path.replace(/\{[^}]+\}/g, '[^/]+')}/?$`),
  methods: new Set(Object.keys(operations)),
}));
const ajv = new Ajv({ strict: false });
addFormats(ajv);
const validators = Object.fromEntries(['RegisterInput', 'VerifyCodeInput', 'LoginInput', 'ResetStartInput', 'ResetFinishInput'].map((name) => [name, ajv.compile({ components: spec.components, $ref: `#/components/schemas/${name}` })]));

const defaultFrontendDir = fileURLToPath(new URL('../dist/', import.meta.url));

export function createApp({ pool, loadUser, adminRouter, recordInitialGrant, challengeSecret, turnstileSecret, allowedOrigins, secureCookies = true, turnstileHostname, turnstileSiteKey = '', turnstileVerifier = verifyTurnstile, frontendDir = defaultFrontendDir }) {
  if (Buffer.byteLength(challengeSecret ?? '') < 32 || !turnstileSecret || !allowedOrigins?.length) throw new Error('Security configuration missing');
  const app = express();
  const auth = createAuthService({ pool, challengeSecret });
  const accounts = createAccountService(pool, { recordInitialGrant });
  app.disable('x-powered-by');
  app.get('/healthz', (_req, res) => res.set('Cache-Control', 'no-store').status(200).json({ status: 'ok' }));
  app.set('view engine', 'ejs');
  app.set('views', fileURLToPath(new URL('./views', import.meta.url)));
  app.use('/ui', express.static(fileURLToPath(new URL('../public/ui/', import.meta.url))));
  app.use('/assets/fonts', express.static(fileURLToPath(new URL('../public/assets/fonts/', import.meta.url))));
  app.use((req, res, next) => { req.requestId = randomUUID(); res.set('Cache-Control', 'no-store'); next(); });
  app.use(express.json({ limit: '16kb' }));
  app.use((req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !isAllowedOrigin(req.get('origin'), allowedOrigins)) return next(new ServiceError('INVALID_ORIGIN', 403));
    next();
  });
  const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: secureCookies, path: '/', maxAge: 12 * 60 * 60 * 1000 };
  function token(req) {
    const pair = (req.headers.cookie ?? '').split(';').map((x) => x.trim()).find((x) => x.startsWith('zuma_session='));
    return pair?.slice('zuma_session='.length) ?? '';
  }
  async function session(req, res, next) {
    req.user = await auth.authenticate(token(req));
    if (!req.user) throw new ServiceError('SESSION_REQUIRED', 401);
    next();
  }
  function clientOnly(req, res, next) {
    if (req.user.role !== 'client') return next(new ServiceError('FORBIDDEN', 403));
    next();
  }
  function validate(name) {
    return (req, res, next) => {
      if (!validators[name](req.body)) return next(new ServiceError('VALIDATION_FAILED', 422));
      next();
    };
  }
  async function rateLimit(req, res, next) {
    // Store a one-way bucket key and perform the counter update atomically in PostgreSQL.
    const bucket = createHash('sha256').update(`${challengeSecret}:${req.ip}:${req.path}`).digest('hex');
    const result = await pool.query(`INSERT INTO auth_rate_limits(bucket_hash,attempts,expires_at) VALUES($1,1,now()+interval '15 minutes')
      ON CONFLICT(bucket_hash) DO UPDATE SET attempts=CASE WHEN auth_rate_limits.expires_at<=now() THEN 1 ELSE auth_rate_limits.attempts+1 END,
      expires_at=CASE WHEN auth_rate_limits.expires_at<=now() THEN now()+interval '15 minutes' ELSE auth_rate_limits.expires_at END RETURNING attempts`, [bucket]);
    if (result.rows[0].attempts > 20) throw new ServiceError('RATE_LIMITED', 429);
    next();
  }
  async function turnstile(req, res, next) {
    let ok;
    try { ok = await turnstileVerifier({ secret: turnstileSecret, token: req.body.turnstileToken, expectedHostname: turnstileHostname }); }
    catch { throw new ServiceError('TURNSTILE_UNAVAILABLE', 503); }
    if (!ok) throw new ServiceError('TURNSTILE_FAILED', 422);
    next();
  }
  const authController = createAuthController({ auth, loadUser, getToken: token, cookieOptions });
  const accountController = createAccountController(accounts);
  const api = createApiRouter({ auth: authController, accounts: accountController, validate, rateLimit, turnstile, session, clientOnly });
  app.use('/api/v1', api);
  if (adminRouter) {
    // The module's router expects paths beginning /admin or /technical and
    // verifies permissions again in its own transaction. Do not mount it on
    // unrelated API paths because its authorization middleware covers all paths.
    app.use('/api/v1', (req, res, next) => {
      if (!/^\/(admin|technical)(\/|$)/.test(req.path)) return next();
      return session(req, res, (error) => error ? next(error) : adminRouter(req, res, next));
    });
  }
  app.get('/account-summary', session, clientOnly, accountController.summary);
  app.use('/api/v1', (req, res) => {
    const unavailable = declaredRoutes.some(({ pattern, methods }) =>
      pattern.test(req.path) && methods.has(req.method.toLowerCase()));
    res.status(unavailable ? 501 : 404).json({
      error: {
        code: unavailable ? 'FEATURE_UNAVAILABLE' : 'ENDPOINT_NOT_FOUND',
        requestId: req.requestId,
      },
    });
  });
  const entryPath = join(frontendDir, 'index.html');
  if (existsSync(entryPath)) {
    if (turnstileSiteKey && !/^[A-Za-z0-9_-]+$/.test(turnstileSiteKey)) throw new Error('Invalid Turnstile site key');
    const publicConfig = `<meta name="zuma-turnstile-site-key" content="${turnstileSiteKey}">`;
    const entryHtml = readFileSync(entryPath, 'utf8').replace('</head>', publicConfig + '</head>');
    const sendEntry = (_req, res) => res.set('Cache-Control', 'no-store').type('html').send(entryHtml);
    app.get(['/', '/index.html'], sendEntry);
    app.use(express.static(frontendDir, { index: false, redirect: false }));
    app.get('/{*page}', (req, res, next) => {
      if (!req.accepts('html') || req.path.includes('.') || /^\/(?:api|assets|learning|ui)(?:\/|$)/.test(req.path)) return next();
      return sendEntry(req, res);
    });
  }
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const isBodyError = err.type === 'entity.parse.failed' || err.type === 'entity.too.large';
    const status = isBodyError ? 422 : err instanceof ServiceError ? err.status : 500;
    const code = isBodyError ? 'VALIDATION_FAILED' : err instanceof ServiceError ? err.code : 'INTERNAL_ERROR';
    if (status === 500) console.error(JSON.stringify({ requestId: req.requestId, code, message: 'Unhandled server error' }));
    res.status(status).json({ error: { code, requestId: req.requestId } });
  });
  return app;
}
