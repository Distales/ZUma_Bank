import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { validRegistrationIdentity } from './auth-service.mjs';
import { inTransaction } from './db.mjs';
import { executeAdminMoneyAction } from './transfer-service.mjs';
import { createAdminRouter } from './admin/router.mjs';
import { createAdminService } from './admin/service.mjs';
import { createPgAdminStore } from './admin/pg-store.mjs';
import { AdminError } from './admin/errors.mjs';

export async function resolveActor(client, actorId) {
  const result = await client.query('SELECT id, role, blocked FROM users WHERE id=$1 FOR SHARE', [actorId]);
  return result.rows[0] ?? null;
}

async function selectTarget(client, action) {
  const accountTarget = Object.hasOwn(action, 'accountId');
  const result = accountTarget
    ? await client.query("SELECT a.user_id AS id FROM accounts a JOIN users u ON u.id=a.user_id WHERE a.id=$1 AND u.role='client'", [action.accountId])
    : await client.query("SELECT id FROM users WHERE id=$1 AND role IN ('client','admin')", [action.userId]);
  if (!result.rowCount) throw new AdminError('TARGET_NOT_FOUND', 404);
  return result.rows[0].id;
}

async function validateTarget(client, action) {
  if (!action.reason?.trim()) throw new AdminError('VALIDATION_FAILED', 422);
  await selectTarget(client, action);
}

async function createStaff(client, input, role) {
  if (!validRegistrationIdentity(input)) throw new AdminError('VALIDATION_FAILED', 422);
  const hash = await bcrypt.hash(input.password, 12);
  const result = await client.query(
    'INSERT INTO users(id,first_name,last_name,username,phone,password_hash,role) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id,first_name AS "firstName",last_name AS "lastName",username,phone',
    [randomUUID(), input.firstName.trim(), input.lastName.trim(), input.username, input.phone, hash, role],
  );
  if (!result.rowCount) throw new AdminError('IDENTIFIER_UNAVAILABLE', 409);
  return result.rows[0];
}

async function executeAction(client, action, context) {
  const ownerId = await selectTarget(client, action);
  if (action.accountId) {
    const owner = await client.query("SELECT role,blocked FROM users WHERE id=$1 FOR SHARE", [ownerId]);
    if (owner.rows[0]?.role !== 'client') throw new AdminError('TARGET_NOT_FOUND', 404);
    if (owner.rows[0].blocked) throw new AdminError('ACTION_NOT_APPLICABLE', 409);
    if (['credit_account', 'debit_account'].includes(action.type)) {
      return executeAdminMoneyAction(client, action, context);
    }
    const status = action.type === 'block_account' ? 'blocked' : 'active';
    const result = await client.query("UPDATE accounts SET status=$2 WHERE id=$1 AND status<>$2 RETURNING id",
      [action.accountId, status]);
    if (!result.rowCount) throw new AdminError('ACTION_NOT_APPLICABLE', 409);
    return;
  }

  const target = await client.query('SELECT id,role,blocked FROM users WHERE id=$1 FOR UPDATE', [ownerId]);
  const user = target.rows[0];
  if (!user || !['client', 'admin'].includes(user.role)) throw new AdminError('TARGET_NOT_FOUND', 404);
  if (user.blocked || (action.type === 'block_client' && user.role !== 'client') ||
      (action.type === 'change_role' && user.role === action.newRole)) {
    throw new AdminError('ACTION_NOT_APPLICABLE', 409);
  }
  // Transfers lock accounts before writing. A recipient blocked or promoted concurrently
  // can therefore be rechecked under the same account lock in the transfer transaction.
  await client.query('SELECT id FROM accounts WHERE user_id=$1 ORDER BY id FOR UPDATE', [ownerId]);
  if (action.type === 'block_client') await client.query('UPDATE users SET blocked=true WHERE id=$1', [ownerId]);
  else await client.query('UPDATE users SET role=$2 WHERE id=$1', [ownerId, action.newRole]);
  await client.query('DELETE FROM sessions WHERE user_id=$1', [ownerId]);
  await client.query("UPDATE auth_challenges SET used_at=now() WHERE user_id=$1 AND purpose='password_reset' AND used_at IS NULL", [ownerId]);
}

export function createBankAdminRouter({ pool, allowedOrigins }) {
  const store = createPgAdminStore(pool);
  const service = createAdminService({
    store, resolveActor, validateTarget, executeAction,
    createAdministrator: (client, input) => createStaff(client, input, 'admin'),
  });
  return createAdminRouter({ service, allowedOrigins });
}

export async function ensureSuperadmin(pool, input) {
  return inTransaction(pool, async client => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('zuma-superadmin-bootstrap'))");
    const existing = await client.query("SELECT id,username,phone FROM users WHERE role='superadmin'");
    if (existing.rowCount) {
      if (existing.rowCount === 1 && existing.rows[0].username === input.username && existing.rows[0].phone === input.phone) {
        return false;
      }
      throw new AdminError('SUPERADMIN_ALREADY_EXISTS', 409);
    }
    const user = await createStaff(client, input, 'superadmin');
    await client.query('INSERT INTO developer_private.audit VALUES($1,$2,$3,$4,now())',
      [randomUUID(), user.id, { type: 'bootstrap_superadmin', userId: user.id }, randomUUID()]);
    return true;
  });
}
