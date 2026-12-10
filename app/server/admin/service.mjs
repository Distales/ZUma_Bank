import { randomUUID } from 'node:crypto';
import { decide, getStatus, markExecuted } from './approval-policy.mjs';
import { AdminError } from './errors.mjs';

const lifetime = 24 * 60 * 60 * 1000;
const staffRoles = ['admin', 'superadmin'];
const technicalOnlyActions = new Set(['change_role', 'delete_account', 'delete_user', 'open_account', 'set_account_balance']);

function requireOrdinaryAction(action) {
  if (technicalOnlyActions.has(action.type)) throw new AdminError('FORBIDDEN', 403);
}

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

  async function describe(tx, request) {
    return (await tx.describeRequests([request]))[0];
  }

  async function requireEligibleParticipants(tx, request) {
    const participants = [request.initiatorId, ...request.decisions
      .filter(decision => decision.type === 'approve').map(decision => decision.reviewerId)];
    for (const id of [...new Set(participants)].sort()) {
      const actor = await resolveActor(tx.client, id);
      if (actor?.role !== 'admin' || actor.blocked) {
        throw new AdminError('REQUEST_PARTICIPANT_INELIGIBLE', 409);
      }
    }
  }

  return {
    async create(actorId, action, key) {
      return store.transaction(async (tx) => {
        await authorize(tx, actorId, ['admin']);
        requireOrdinaryAction(action);
        const request = await tx.idempotent(actorId, 'admin.request', key, action, async () => {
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
        return describe(tx, request);
      });
    },

    async get(actorId, id) {
      return store.transaction(async (tx) => {
        const actor = await authorize(tx, actorId, staffRoles);
        const request = await tx.lockRequest(id);
        if (!request) throw new AdminError('REQUEST_NOT_FOUND', 404);
        const now = clock();
        const current = actor.role === 'superadmin'
          ? { ...request, status: getStatus(request, now) }
          : await expire(tx, request, actorId, now);
        return describe(tx, current);
      });
    },

    async list(actorId, options) {
      return store.transaction(async (tx) => {
        await authorize(tx, actorId, staffRoles);
        const page = await tx.listRequests(options, clock());
        return { ...page, items: await tx.describeRequests(page.items) };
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
        requireOrdinaryAction(request.action);
        request = decide(request, actor, decision, now);
        if (request.status === 'ready') {
          await requireEligibleParticipants(tx, request);
          await executeAction(tx.client, request.action, {
            operationId: request.id, actorId, initiatorId: request.initiatorId,
          });
          request = markExecuted(request, now);
        }
        await tx.saveRequest(request);
        await tx.audit(actorId, decision.type === 'reject' ? 'request.rejected' : 'request.approved', id, now);
        if (request.status === 'executed') await tx.audit(actorId, 'request.executed', id, now);
        return { request: await describe(tx, request) };
      });
      if (result.expired) throw new AdminError('EXPIRED', 409);
      return result.request;
    },

    async audit(actorId, options) {
      return store.transaction(async (tx) => {
        const actor = await authorize(tx, actorId, staffRoles);
        return tx.listAudit(options, actor.role === 'superadmin');
      });
    },

    async developerAudit(actorId, options) {
      return store.transaction(async (tx) => {
        await authorize(tx, actorId, ['superadmin']);
        return tx.listDeveloperAudit(actorId, options);
      });
    },

    async lookupUser(actorId, identifier) {
      return store.transaction(async (tx) => {
        const actor = await authorize(tx, actorId, staffRoles);
        const result = await tx.lookupUser(identifier, actor.role === 'superadmin');
        if (!result) throw new AdminError('TARGET_NOT_FOUND', 404);
        if (actor.role === 'superadmin') {
          await tx.technicalAudit(actorId, { type: 'lookup_user', userId: result.id }, randomUUID(), clock());
        }
        return result;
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
          const result = await executeAction(tx.client, action, { operationId, actorId, technical: true });
          const accountId = result?.accountId;
          await tx.technicalAudit(actorId, accountId ? { ...action, accountId } : action, operationId, clock());
          return { operationId, status: 'executed', ...(accountId && { accountId }) };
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
