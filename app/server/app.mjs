import express from 'express';
import helmet from 'helmet';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { createAuthService, ServiceError } from './auth-service.mjs';
import { createAccountService } from './account-service.mjs';
import { createTransferService, recordInitialGrant } from './transfer-service.mjs';
import { createRecipientService } from './recipient-service.mjs';
import { createRatesService } from './rates-service.mjs';
import { createBankAdminRouter } from './admin-adapters.mjs';
import { createNotificationService } from './notification-service.mjs';
import { isAllowedOrigin, verifyTurnstile } from './security.mjs';
import { createAuthController } from './controllers/auth-controller.mjs';
import { createAccountController } from './controllers/account-controller.mjs';
import { createTransferController } from './controllers/transfer-controller.mjs';
import { createRecipientController } from './controllers/recipient-controller.mjs';
import { createApiRouter } from './routes/api.mjs';
import { createLearningJwtRouter } from './routes/learning-jwt.mjs';
import { createPersonalRouter } from './routes/personal.mjs';
import { createProductsRouter } from './routes/products.mjs';

const spec = JSON.parse(readFileSync(new URL('../../docs/openapi.json', import.meta.url)));
const declaredRoutes = Object.entries(spec.paths).map(([path, operations]) => ({
  pattern: new RegExp(`^${path.replace(/\{[^}]+\}/g, '[^/]+')}/?$`),
  methods: new Set(Object.keys(operations)),
}));
const ajv = new Ajv({ strict: false });
addFormats(ajv);
const validators = Object.fromEntries(['RegisterInput', 'VerifyCodeInput', 'LoginInput', 'ResetStartInput', 'ResetFinishInput'].map((name) => [name, ajv.compile({ components: spec.components, $ref: `#/components/schemas/${name}` })]));

const defaultFrontendDir = fileURLToPath(new URL('../dist/', import.meta.url));
const transmissions = [
  { title: 'ЗЕРКАЛО', message: 'Отражение моргнуло первым. Потом показало, кто стоит за тобой.' },
  { title: 'ЭХО', message: 'Твой голос донёсся из пустой комнаты. Он просил тебя не отвечать.' },
  { title: 'ПЕПЕЛ', message: 'Под пеплом лежит отпечаток ладони. Снизу его накрыла другая.' },
  { title: 'ГЛАЗ', message: 'Печать закрыли воском. Глаз под воском всё равно поворачивается вслед за тобой.' },
  { title: 'ПРОВАЛ', message: 'Повернись к колодцу спиной. Послушай, как он становится глубже.' },
  { title: 'ПЕРЕМОТКА', message: 'Плёнка кончилась. В последнем кадре кто-то продолжает приближаться.' },
  { title: 'ДВЕРЬ', message: 'На лестнице нет этого этажа. Дверь всё равно открылась.' },
  { title: 'СЛЕД', message: 'Мокрые следы начинаются у кровати. Последний отпечаток на потолке.' },
  { title: 'ШКАФ', message: 'Шкаф заперт изнутри. Кто-то очень терпеливо примеряет твою одежду.' },
  { title: 'СТУК', message: 'Три удара в стену. Отвечают из комнаты у тебя за спиной.' },
  { title: 'КЛЮЧ', message: 'Ключ повернулся сам. С той стороны сказали твоё имя.' },
  { title: 'ВОЛОСЫ', message: 'Из сливного отверстия тянется прядь. Она натягивается, если отойти.' },
  { title: 'СОН', message: 'Во сне ты считал зубы. Утром досчитал кто-то под подушкой.' },
  { title: 'ЛИФТ', message: 'Лифт едет вниз уже час. Кнопки медленно проступают изнутри металла.' },
  { title: 'ОКНО', message: 'За окном стоят люди. Ты живёшь на девятом этаже.' },
  { title: 'СЪЁМКА', message: 'На ночной записи ты просыпаешься, садишься и всю ночь смотришь на себя.' },
  { title: 'ЗАПИСЬ', message: 'На диктофоне слышно твоё дыхание. Второе постепенно подстраивается под первое.' },
  { title: 'ЧАСЫ', message: 'В три ночи часы пошли обратно. Шаги в коридоре продолжили приближаться.' },
  { title: 'СОСЕД', message: 'Сосед за стеной перестал кашлять. Теперь он пробует дышать твоими лёгкими.' },
  { title: 'КОМНАТА', message: 'Комната стала на шаг короче. Измерь её снова.' },
  { title: 'ВИТРИНА', message: 'Манекен смотрит на твоё отражение. От отражения он ждёт кивка.' },
  { title: 'ГОЛОС', message: 'Приёмник сказал: «Тише». Шёпот шёл из-под его выключенного динамика.' },
  { title: 'ПРОСТЫНЯ', message: 'Под простынёй нет тела. Всё, что было под ней, теперь ходит по комнате.' },
  { title: 'ПОЧЕРК', message: 'Твоя рука записала: «Спрячь лицо». Ты всё это время держал глаза закрытыми.' },
  { title: 'СВЕЧА', message: 'Пламя гаснет на каждом выдохе. Ты ещё ни разу не дышал.' },
  { title: 'ЛЕСТНИЦА', message: 'На счёт «семь» под ступенью стало тесно. Считай дальше вслух.' },
  { title: 'ТЕЛЕФОН', message: 'В трубке попросили выключить свет. Отражение на экране послушалось.' },
  { title: 'СЕМЬЯ', message: 'На семейном снимке ты стоишь в чужой одежде. Сегодня она висит у тебя в шкафу.' },
  { title: 'ПОТОЛОК', message: 'С потолка падает пыль. Кто-то осторожно переставляет пальцы с другой стороны.' },
  { title: 'ОБРАТНО', message: 'Тень шла за тобой до дверей. В комнату она вошла первой.' },
  { title: 'ПРИМЕТА', message: 'Не смотри в глазок дважды. Первый раз из коридора смотрят на тебя.' },
  { title: 'МАЯК', message: 'Маяк светит в глубину, под воду. В ответ снизу медленно раскрывается глаз.' },
  { title: 'КРОВАТЬ', message: 'Матрас прогнулся рядом с тобой. Тёплое место сдвинулось ближе.' },
  { title: 'ПОРОГ', message: 'Ты переступил порог. Что-то продолжает стоять там в твоей позе.' },
  { title: 'БЕЛЫЙ ШУМ', message: 'Останови шум на полуслове. Услышишь, как кто-то заканчивает фразу у самого уха.' },
  { title: 'ПОСЛЕДНИЙ СИГНАЛ', message: 'У этого сообщения нет отправителя. Ответ уже напечатан твоими пальцами.' },
];

export function createApp({ pool, loadUser, adminRouter, recordInitialGrant: recordGrant = recordInitialGrant, challengeSecret, turnstileSecret, allowedOrigins, secureCookies = true, turnstileHostname, turnstileSiteKey = '', turnstileVerifier = verifyTurnstile, ratesFetcher, jwtClock, frontendDir = defaultFrontendDir }) {
  if (Buffer.byteLength(challengeSecret ?? '') < 32 || !turnstileSecret || !allowedOrigins?.length) throw new Error('Security configuration missing');
  const app = express();
  const auth = createAuthService({ pool, challengeSecret });
  const accounts = createAccountService(pool, { recordInitialGrant: recordGrant });
  const transfers = createTransferService(pool);
  const recipients = createRecipientService(pool);
  const getRates = createRatesService(ratesFetcher);
  const pollNotifications = createNotificationService(pool);
  app.use(helmet({
    contentSecurityPolicy: false,
    strictTransportSecurity: secureCookies ? undefined : false,
    crossOriginResourcePolicy: false,
  }));
  app.use(['/api', '/account-summary'], (_req, res, next) => {
    res.set('X-Robots-Tag', 'noindex');
    next();
  });
  app.get('/healthz', (_req, res) => res.set('Cache-Control', 'no-store').status(200).json({ status: 'ok' }));
  app.get('/api/666', (_req, res) => {
    const index = randomInt(transmissions.length);
    res.set('Cache-Control', 'no-store').json({ index: index + 1, ...transmissions[index] });
  });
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
  const api = createApiRouter({ auth: authController, accounts: accountController, transfers: createTransferController(transfers), recipients: createRecipientController(recipients), validate, rateLimit, turnstile, session, clientOnly });
  app.use('/api/learning/jwt', createLearningJwtRouter(jwtClock));
  app.get('/learning/bootstrap.min.css', (_req, res) => {
    const path = fileURLToPath(new URL('../node_modules/bootstrap/dist/css/bootstrap.min.css', import.meta.url));
    res.sendFile(path, { maxAge: '1d' });
  });
  app.get('/api/v1/rates', async (_req, res) => res.json(await getRates()));
  app.get('/api/v1/notifications', session, clientOnly, async (req, res) => {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    res.once('close', cancel);
    try {
      const page = await pollNotifications(req.user.id, req.query, controller.signal);
      // A session revoked while the request was waiting cannot receive its events.
      const current = await auth.authenticate(token(req));
      if (!current) throw new ServiceError('SESSION_REQUIRED', 401);
      if (current.role !== 'client') throw new ServiceError('FORBIDDEN', 403);
      if (!controller.signal.aborted) res.json(page);
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      res.off('close', cancel);
    }
  });
  app.post('/api/v1/notifications/read', session, clientOnly, async (req, res) => {
    res.json(await pollNotifications.markRead(req.user.id, req.body));
  });
  app.use('/api/v1/products', session, clientOnly, createProductsRouter({ pool }));
  app.use('/api/v1', createPersonalRouter({ pool, session, clientOnly }));
  app.use('/api/v1', api);
  const staffApi = adminRouter ?? createBankAdminRouter({ pool, allowedOrigins });
  // The module's router expects paths beginning /admin or /technical and
  // verifies permissions again in its own transaction. Do not mount it on
  // unrelated API paths because its authorization middleware covers all paths.
  app.use('/api/v1', (req, res, next) => {
    if (!/^\/(admin|technical)(\/|$)/.test(req.path)) return next();
    return session(req, res, (error) => error ? next(error) : staffApi(req, res, next));
  });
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
  app.get('/learning/goals.html', (_req, res) => res.redirect(302, '/goals'));
  const entryPath = join(frontendDir, 'index.html');
  if (existsSync(entryPath)) {
    if (turnstileSiteKey && !/^[A-Za-z0-9_-]+$/.test(turnstileSiteKey)) throw new Error('Invalid Turnstile site key');
    const publicConfig = `<meta name="zuma-turnstile-site-key" content="${turnstileSiteKey}">`;
    const entryHtml = readFileSync(entryPath, 'utf8').replace('</head>', publicConfig + '</head>');
    const privateEntryHtml = entryHtml.replace(/\s*<link[^>]+rel="canonical"[^>]*>/, '');
    const sendEntry = (_req, res) => res.set('Cache-Control', 'no-store').type('html').send(entryHtml);
    app.get(['/', '/index.html'], sendEntry);
    app.get('/666', (_req, res) => res.sendFile(join(frontendDir, '666', 'index.html')));
    app.use(express.static(frontendDir, { index: false, redirect: false }));
    app.get('/{*page}', (req, res, next) => {
      if (!req.accepts('html') || req.path.includes('.') || /^\/(?:api|assets|learning|ui|666)(?:\/|$)/.test(req.path)) return next();
      return res.set('X-Robots-Tag', 'noindex').type('html').send(privateEntryHtml);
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
