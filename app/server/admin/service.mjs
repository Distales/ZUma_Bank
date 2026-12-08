import { randomUUID } from 'node:crypto';
import { decide, getStatus, markExecuted } from './approval-policy.mjs';
import { AdminError } from './errors.mjs';

const lifetime = 24 * 60 * 60 * 1000;

// resolveActor and executeAction must use the supplied transaction client.
// executeAction must enforce target rules and write the shared monetary ledger.
export function createAdminService({
  store, resolveActor, validateTarget, executeAction, createAdministrator, clock = Date.now,
}) {
  async function authorize(tx, actorId, roles) {
    const actor = await resolveActor(tx.client, actorId);
    if (!actor) throw new AdminError('SESSION_REQUIRED', 401);
    if (actor.blocked || !roles.includes(actor.role)) throw new AdminError('FORBIDDEN', 403);
    return actor;
  }

  async function expire(tx, request, actorId, now) {
    if (getStatus(request, now) === 'expired' && request.status === 'pending') {
      request = { ...request, status: 'expired' };
      await tx.saveRequest(request);
      await tx.audit(actorId, 'request.expired', request.id, now);
    }
    return request;
  }

  return {
    async create(actorId, action, key) {
      return store.transaction(async (tx) => {
        await authorize(tx, actorId, ['admin']);
        return tx.idempotent(actorId, 'admin.request', key, action, async () => {
          await validateTarget(tx.client, action);
          const now = clock();
          const request = {
            id: randomUUID(), initiatorId: actorId, action: structuredClone(action),
            status: 'pending', decisions: [], createdAt: now,
            expiresAt: now + lifetime, executedAt: null,
          };
          await tx.insertRequest(request);
          await tx.audit(actorId, 'request.created', request.id, now);
          return request;
        });
      });
    },

    async get(actorId, id) {
      return store.transaction(async (tx) => {
        const actor = await authorize(tx, actorId, ['admin', 'superadmin']);
        const request = await tx.lockRequest(id);
        if (!request) throw new AdminError('REQUEST_NOT_FOUND', 404);
        const now = clock();
        if (actor.role === 'superadmin') return { ...request, status: getStatus(request, now) };
        return expire(tx, request, actorId, now);
      });
    },

    async list(actorId, options) {
      return store.transaction(async (tx) => {
        await authorize(tx, actorId, ['admin', 'superadmin']);
        return tx.listRequests(options, clock());
      });
    },

    async decide(actorId, id, decision) {
      // Commit expiry even though the HTTP operation returns EXPIRED.
      const result = await store.transaction(async (tx) => {
        const actor = await authorize(tx, actorId, ['admin']);
        let request = await tx.lockRequest(id);
        if (!request) throw new AdminError('REQUEST_NOT_FOUND', 404);
        const now = clock(); // Read after waiting for the row lock.
        request = await expire(tx, request, actorId, now);
        if (request.status === 'expired') return { expired: true };
        request = decide(request, actor, decision, now);
        if (request.status === 'ready') {
          // A demoted/blocked initiator cannot leave an executable privileged request.
          await authorize(tx, request.initiatorId, ['admin']);
          await executeAction(tx.client, request.action, {
            operationId: request.id, actorId, initiatorId: request.initiatorId,
          });
          request = markExecuted(request, now);
        }
        await tx.saveRequest(request);
        await tx.audit(actorId, decision.type === 'reject' ? 'request.rejected' : 'request.approved', id, now);
        if (request.status === 'executed') await tx.audit(actorId, 'request.executed', id, now);
        return { request };
      });
      if (result.expired) throw new AdminError('EXPIRED', 409);
      return result.request;
    },

    async audit(actorId, options) {
      return store.transaction(async (tx) => {
        await authorize(tx, actorId, ['admin', 'superadmin']);
        return tx.listAudit(options);
      });
    },

    async listUsers(actorId, options) {
      return store.transaction(async (tx) => {
        await authorize(tx, actorId, ['superadmin']);
        const result = await tx.listUsers(options);
        await tx.technicalAudit(actorId, { type: 'list_users' }, randomUUID(), clock());
        return result;
      });
    },

    async technical(actorId, action, key) {
      return store.transaction(async (tx) => {
        await authorize(tx, actorId, ['superadmin']);
        return tx.idempotent(actorId, 'technical.action', key, action, async () => {
          const operationId = randomUUID();
          await validateTarget(tx.client, action);
          await executeAction(tx.client, action, { operationId, actorId, technical: true });
          await tx.technicalAudit(actorId, action, operationId, clock());
          return { operationId, status: 'executed' };
        });
      });
    },

    async createAdministrator(actorId, input) {
      return store.transaction(async (tx) => {
        await authorize(tx, actorId, ['superadmin']);
        const user = await createAdministrator(tx.client, input);
        await tx.technicalAudit(actorId, { type: 'create_admin', userId: user.id }, randomUUID(), clock());
        return {
          id: user.id, firstName: user.firstName, lastName: user.lastName,
          username: user.username, phone: user.phone, role: 'admin',
        };
      });
    },
  };
}

export function requestToJson(request) {
  const iso = (value) => value === null ? null : new Date(value).toISOString();
  return {
    ...request,
    createdAt: iso(request.createdAt), expiresAt: iso(request.expiresAt),
    executedAt: iso(request.executedAt),
    decisions: request.decisions.map((decision) => ({ ...decision, decidedAt: iso(decision.decidedAt) })),
  };
}
