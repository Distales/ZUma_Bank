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
         WHERE ($2::uuid IS NULL OR id > $2)
           AND ($3::text IS NULL OR
             CASE WHEN data->>'status'='pending' AND (data->>'expiresAt')::bigint <= $1
               THEN 'expired' ELSE data->>'status' END = $3)
         ORDER BY id LIMIT $4`,
        [now, cursor, status ?? null, limit + 1]);
      return page(result.rows.map((row) => ({ ...row.data, status: row.effective_status })), limit);
    },
    async listUsers({ limit = 25, cursor = null }) {
      const result = await client.query(
        'SELECT id, username, role, blocked FROM users WHERE ($1::uuid IS NULL OR id > $1) ORDER BY id LIMIT $2',
        [cursor, limit + 1]);
      return page(result.rows, limit);
    },

    async listAudit({ limit = 25, cursor = null }) {
      const result = await client.query(
        `SELECT id, actor_id AS "actorId", action, target_id AS "targetId", created_at AS "createdAt"
         FROM admin_module.audit WHERE ($1::uuid IS NULL OR id > $1) ORDER BY id LIMIT $2`,
        [cursor, limit + 1]);
      return page(result.rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })), limit);
    },
  };
}
