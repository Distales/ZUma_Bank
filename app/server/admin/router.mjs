import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import express from 'express';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { AdminError } from './errors.mjs';
import { ServiceError } from '../auth-service.mjs';
import { requestToJson } from './service.mjs';

const contract = JSON.parse(readFileSync(new URL('../../../docs/openapi.json', import.meta.url)));
const ajv = new Ajv({ strict: false });
addFormats(ajv);
function schema(name) {
  return ajv.compile({ components: contract.components, $ref: '#/components/schemas/' + name });
}
const actionValid = schema('AdminAction');
const technicalActionValid = schema('TechnicalAction');
const decisionValid = schema('DecisionInput');
const adminValid = schema('CreateAdminInput');
const uuidValid = ajv.compile({ type: 'string', format: 'uuid' });
const userLookupValid = ajv.compile({
  type: 'object', additionalProperties: false, required: ['identifier'],
  properties: { identifier: { type: 'string', minLength: 1, maxLength: 64 } },
});
const pageValid = ajv.compile({
  type: 'object', additionalProperties: false,
  properties: {
    limit: { type: 'integer', minimum: 1, maximum: 100 },
    cursor: { type: 'string', format: 'uuid' },
    status: { enum: ['pending', 'executed', 'rejected', 'expired'] },
  },
});

// Mount after the shared session middleware, which supplies req.user from
// a verified session. The service rechecks the actor inside its transaction.
export function createAdminRouter({ service, allowedOrigins }) {
  const origins = new Set(allowedOrigins);
  const router = express.Router();
  router.use((req, res, next) => {
    req.adminRequestId = randomUUID();
    if (!req.user?.id) return next(new AdminError('SESSION_REQUIRED', 401));
    if (!['admin', 'superadmin'].includes(req.user.role)) return next(new AdminError('FORBIDDEN', 403));
    if (req.method !== 'GET' && !origins.has(req.get('origin'))) {
      return next(new AdminError('INVALID_ORIGIN', 403));
    }
    next();
  });
  router.use(express.json({ limit: '16kb' }));
  function validate(valid, input) {
    if (!valid(input)) throw new AdminError('VALIDATION_FAILED');
  }
  function options(req, withStatus = false) {
    const result = { ...req.query };
    if (result.limit !== undefined) result.limit = Number(result.limit);
    validate(pageValid, result);
    if (!withStatus && result.status !== undefined) throw new AdminError('VALIDATION_FAILED');
    return result;
  }
  function key(req) {
    const value = req.get('Idempotency-Key');
    validate(uuidValid, value);
    return value;
  }
  router.post('/admin/requests', async (req, res) => {
    validate(actionValid, req.body);
    const result = await service.create(req.user.id, req.body, key(req));
    res.status(201).json(requestToJson(result));
  });
  router.get('/admin/requests', async (req, res) => {
    const page = await service.list(req.user.id, options(req, true));
    res.json({ ...page, items: page.items.map(requestToJson) });
  });
  router.get('/admin/requests/:requestId', async (req, res) => {
    validate(uuidValid, req.params.requestId);
    res.json(requestToJson(await service.get(req.user.id, req.params.requestId)));
  });
  router.post('/admin/requests/:requestId/decisions', async (req, res) => {
    validate(uuidValid, req.params.requestId);
    validate(decisionValid, req.body);
    res.json(requestToJson(await service.decide(req.user.id, req.params.requestId, req.body)));
  });
  router.get('/admin/audit', async (req, res) => {
    res.json(await service.audit(req.user.id, options(req)));
  });
  router.get('/admin/users', async (req, res) => {
    const query = { ...req.query };
    if (typeof query.identifier === 'string') query.identifier = query.identifier.trim();
    validate(userLookupValid, query);
    res.json(await service.lookupUser(req.user.id, query.identifier));
  });
  router.get('/technical/audit', async (req, res) => {
    res.json(await service.developerAudit(req.user.id, options(req)));
  });
  router.get('/technical/users', async (req, res) => {
    res.json(await service.listUsers(req.user.id, options(req)));
  });
  router.post('/technical/actions', async (req, res) => {
    validate(technicalActionValid, req.body);
    res.json(await service.technical(req.user.id, req.body, key(req)));
  });
  router.post('/technical/admins', async (req, res) => {
    validate(adminValid, req.body);
    res.status(201).json(await service.createAdministrator(req.user.id, req.body));
  });
  router.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const policyStatus = {
      FORBIDDEN: 403, SELF_REVIEW: 403, EXPIRED: 409,
      NOT_PENDING: 409, ALREADY_REVIEWED: 409, REASON_REQUIRED: 422, INVALID_DECISION: 422,
    };
    const badBody = error.type === 'entity.parse.failed' || error.type === 'entity.too.large';
    const status = (error instanceof AdminError || error instanceof ServiceError) ? error.status : policyStatus[error.code];
    res.status(badBody ? 422 : status ?? 500).json({
      error: {
        code: badBody ? 'VALIDATION_FAILED' : status ? error.code : 'INTERNAL_ERROR',
        requestId: req.adminRequestId,
      },
    });
  });
  return router;
}
