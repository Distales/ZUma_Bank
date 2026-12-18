import { randomUUID } from 'node:crypto';
import { AdminError } from './errors.mjs';

export function createPgAdminStore(pool) {
  return {
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await work(transaction(client));
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

function page(rows, limit) {
  const more = rows.length > limit;
  const items = rows.slice(0, limit);
  return { items, nextCursor: more ? items.at(-1).id : null };
}

function isoAudit(row) {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

async function describeRequests(client, requests) {
  if (!requests.length) return [];
  const accountIds = [...new Set(requests.map(request => request.action.accountId?.toLowerCase()).filter(Boolean))];
  const accounts = accountIds.length
    ? await client.query('SELECT id, user_id FROM accounts WHERE id=ANY($1::uuid[])', [accountIds])
    : { rows: [] };
  const owners = new Map(accounts.rows.map(row => [row.id, row.user_id]));
  const target = request => request.action.userId?.toLowerCase() ?? owners.get(request.action.accountId?.toLowerCase()) ?? null;
  const userIds = [...new Set(requests.flatMap(request => [request.initiatorId, target(request),
    ...request.decisions.map(decision => decision.reviewerId)]).filter(Boolean))];
  const users = await client.query('SELECT id, username FROM users WHERE deleted_at IS NULL AND id=ANY($1::uuid[])', [userIds]);
  const usernames = new Map(users.rows.map(row => [row.id, row.username]));
  return requests.map(request => ({
    ...request,
    initiatorUsername: usernames.get(request.initiatorId) ?? null,
    targetUserId: target(request),
    targetUsername: usernames.get(target(request)) ?? null,
    decisions: request.decisions.map(decision => ({
      ...decision, reviewerUsername: usernames.get(decision.reviewerId) ?? null,
    })),
  }));
}

function transaction(client) {
  return {
    client,
    async idempotent(actorId, scope, key, input, run) {
      // Serialize concurrent uses of this key, including the first INSERT.
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        [JSON.stringify([actorId, scope, key])]);
      const existing = await client.query(
        'SELECT input = $4::jsonb AS matches, result FROM admin_module.idempotency WHERE actor_id=$1 AND scope=$2 AND key=$3',
        [actorId, scope, key, JSON.stringify(input)]);
      if (existing.rows.length) {
        if (!existing.rows[0].matches) throw new AdminError('IDEMPOTENCY_CONFLICT', 409);
        return existing.rows[0].result;
      }
      const result = await run();
      await client.query('INSERT INTO admin_module.idempotency VALUES ($1,$2,$3,$4,$5)',
        [actorId, scope, key, JSON.stringify(input), JSON.stringify(result)]);
      return result;
    },
    async insertRequest(request) {
      await client.query('INSERT INTO admin_module.requests (id,data) VALUES ($1,$2)', [request.id, JSON.stringify(request)]);
    },
    async lockRequest(id) {
      const result = await client.query('SELECT data FROM admin_module.requests WHERE id=$1 FOR UPDATE', [id]);
      return result.rows[0]?.data;
    },
    async saveRequest(request) {
      await client.query('UPDATE admin_module.requests SET data=$2 WHERE id=$1', [request.id, JSON.stringify(request)]);
    },
    describeRequests: requests => describeRequests(client, requests),
    async audit(actorId, action, targetId, now) {
      await client.query('INSERT INTO admin_module.audit VALUES ($1,$2,$3,$4,$5)',
        [randomUUID(), actorId, action, targetId, new Date(now)]);
    },
    async technicalAudit(actorId, action, operationId, now) {
      await client.query('INSERT INTO developer_private.audit VALUES ($1,$2,$3,$4,$5)',
        [randomUUID(), actorId, JSON.stringify(action), operationId, new Date(now)]);
    },
    async listRequests({ limit = 25, cursor = null, status }, now) {
      const result = await client.query(
        `SELECT id, data,
          CASE WHEN data->>'status'='pending' AND (data->>'expiresAt')::bigint <= $1
            THEN 'expired' ELSE data->>'status' END AS effective_status
         FROM admin_module.requests
         WHERE ($2::uuid IS NULL OR ((data->>'createdAt')::bigint,id) < (
           SELECT (r.data->>'createdAt')::bigint,r.id FROM admin_module.requests r WHERE r.id=$2
         ))
           AND ($3::text IS NULL OR
             CASE WHEN data->>'status'='pending' AND (data->>'expiresAt')::bigint <= $1
               THEN 'expired' ELSE data->>'status' END = $3)
         ORDER BY (data->>'createdAt')::bigint DESC, id DESC LIMIT $4`,
        [now, cursor, status ?? null, limit + 1]);
      return page(result.rows.map((row) => ({ ...row.data, status: row.effective_status })), limit);
    },
    async listUsers({ limit = 25, cursor = null }) {
      const result = await client.query(
        'SELECT id, username, role, blocked FROM users WHERE deleted_at IS NULL AND ($1::uuid IS NULL OR id > $1) ORDER BY id LIMIT $2',
        [cursor, limit + 1]);
      return page(result.rows, limit);
    },

    async lookupUser(identifier, includeTechnical) {
      const result = await client.query(`SELECT id, username, role, blocked FROM users
        WHERE deleted_at IS NULL AND ($2 OR role<>'superadmin') AND (id=$3 OR lower(username)=lower($1))`,
      [identifier, includeTechnical, /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(identifier) ? identifier : null]);
      if (!result.rowCount) return null;
      const user = result.rows[0];
      const accounts = await client.query(`SELECT id, account_number AS "accountNumber", currency,
        balance_minor AS "balanceMinor", is_primary AS "isPrimary", status FROM accounts
        WHERE user_id=$1 ORDER BY is_primary DESC, created_at, id`, [user.id]);
      return { ...user, accounts: accounts.rows.map(row => ({ ...row, balanceMinor: Number(row.balanceMinor) })) };
    },

    async listAudit({ limit = 25, cursor = null }, detailed) {
      const result = await client.query(
        `SELECT e.id, e.actor_id AS "actorId", e.action, e.target_id AS "targetId", e.created_at AS "createdAt"
         ${detailed ? `, u.username AS "actorUsername"
         FROM admin_module.audit e LEFT JOIN users u ON u.id=e.actor_id AND u.deleted_at IS NULL` : 'FROM admin_module.audit e'}
         WHERE ($1::uuid IS NULL OR (e.created_at,e.id) < (
           SELECT prev.created_at,prev.id FROM admin_module.audit prev WHERE prev.id=$1
         ))
         ORDER BY e.created_at DESC, e.id DESC LIMIT $2`,
        [cursor, limit + 1]);
      const resultPage = page(result.rows.map(isoAudit), limit);
      if (!detailed || !resultPage.items.length) return resultPage;

      const requests = await client.query('SELECT data FROM admin_module.requests WHERE id=ANY($1::uuid[])',
        [resultPage.items.map(row => row.targetId)]);
      const described = await describeRequests(client, requests.rows.map(row => row.data));
      const byId = new Map(described.map(request => [request.id, request]));
      const items = resultPage.items.map(row => {
        const request = byId.get(row.targetId);
        const rejected = row.action === 'request.rejected';
        return {
          ...row, requestId: row.targetId,
          targetId: request?.action.accountId ?? request?.action.userId ?? row.targetId,
          targetType: request?.action.accountId ? 'account' : request?.action.userId ? 'user' : 'request',
          targetUsername: request?.targetUsername ?? null,
          outcome: row.action.replace(/^request\./, ''),
          reason: rejected
            ? request?.decisions.find(decision => decision.type === 'reject')?.reason ?? null
            : request?.action.reason ?? null,
          operationId: row.action === 'request.executed' ? request?.id ?? null : null,
        };
      });
      return { ...resultPage, items };
    },
    async listDeveloperAudit(actorId, { limit = 25, cursor = null }) {
      const result = await client.query('SELECT * FROM admin_module.list_developer_audit($1,$2,$3)',
        [actorId, cursor, limit + 1]);
      return page(result.rows.map(isoAudit), limit);
    },
  };
}
