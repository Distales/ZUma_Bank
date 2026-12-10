import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { validRegistrationIdentity } from './auth-service.mjs';
import { inTransaction } from './db.mjs';
import { executeAdminMoneyAction, recordInitialGrant } from './transfer-service.mjs';
import { openClientAccount } from './account-service.mjs';
import { createAdminRouter } from './admin/router.mjs';
import { createAdminService } from './admin/service.mjs';
import { createPgAdminStore } from './admin/pg-store.mjs';
import { AdminError } from './admin/errors.mjs';

export async function resolveActor(client, actorId) {
  const result = await client.query('SELECT id, role, blocked FROM users WHERE id=$1 FOR SHARE', [actorId]);
  return result.rows[0] ?? null;
}

function requireApplicable(action, user, account) {
  if (!user || user.deleted_at || user.role === 'superadmin' || (action.accountId && !account)) {
    throw new AdminError('TARGET_NOT_FOUND', 404);
  }
  if (action.type === 'delete_user') return;
  if (action.type === 'delete_account') {
    if (account.status === 'closed') throw new AdminError('ACTION_NOT_APPLICABLE', 409);
    return;
  }
  if (user.blocked || (action.type === 'change_role' && user.role === action.newRole) ||
      ((account || ['block_client', 'open_account'].includes(action.type)) && user.role !== 'client')) {
    throw new AdminError('ACTION_NOT_APPLICABLE', 409);
  }
  if (account && account.status !== (action.type === 'unblock_account' ? 'blocked' : 'active')) {
    throw new AdminError('ACTION_NOT_APPLICABLE', 409);
  }
}

async function findAccount(client, id, lock = false) {
  if (!id) return undefined;
  const result = await client.query(`SELECT user_id, status, balance_minor FROM accounts WHERE id=$1${lock ? ' FOR UPDATE' : ''}`, [id]);
  if (!result.rowCount) throw new AdminError('TARGET_NOT_FOUND', 404);
  return result.rows[0];
}

async function validateTarget(client, action) {
  if (!action.reason?.trim()) throw new AdminError('VALIDATION_FAILED', 422);
  const account = await findAccount(client, action.accountId);
  const result = await client.query('SELECT role, blocked, deleted_at FROM users WHERE id=$1', [account?.user_id ?? action.userId]);
  requireApplicable(action, result.rows[0], account);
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

async function lockOwnedAccounts(client, ownerId) {
  await client.query('SELECT id FROM accounts WHERE user_id=$1 ORDER BY id FOR UPDATE', [ownerId]);
}

async function closeAccount(client, ownerId, accountId) {
  const account = await client.query("SELECT is_primary FROM accounts WHERE id=$1 AND status<>'closed'", [accountId]);
  if (!account.rowCount) throw new AdminError('ACTION_NOT_APPLICABLE', 409);
  await client.query("UPDATE accounts SET status='closed', is_primary=false WHERE id=$1", [accountId]);
  if (account.rows[0].is_primary) {
    await client.query(`UPDATE accounts SET is_primary=true WHERE id=(
      SELECT id FROM accounts WHERE user_id=$1 AND status='active' ORDER BY created_at,id LIMIT 1)`, [ownerId]);
  }
}

async function executeAction(client, action, context) {
  if (['change_role', 'delete_user', 'delete_account', 'open_account', 'set_account_balance'].includes(action.type) && !context.technical) {
    throw new AdminError('FORBIDDEN', 403);
  }
  const account = await findAccount(client, action.accountId);
  const ownerId = account?.user_id ?? action.userId;
  const ownerLock = account && action.type !== 'delete_account' ? 'FOR SHARE' : 'FOR UPDATE';
  const result = await client.query(`SELECT role, blocked, deleted_at FROM users WHERE id=$1 ${ownerLock}`, [ownerId]);
  const current = ownerLock === 'FOR SHARE' ? await findAccount(client, action.accountId, true) : account;
  requireApplicable(action, result.rows[0], current);

  if (action.type === 'open_account') {
    const opened = await openClientAccount(client, ownerId, recordInitialGrant);
    return { accountId: opened.id };
  }
  if (action.type === 'set_account_balance') {
    if (!Number.isSafeInteger(action.balanceMinor) || action.balanceMinor < 0) {
      throw new AdminError('VALIDATION_FAILED', 422);
    }
    const delta = action.balanceMinor - Number(current.balance_minor);
    if (!delta) return;
    return executeAdminMoneyAction(client, {
      type: delta > 0 ? 'credit_account' : 'debit_account',
      accountId: action.accountId,
      amountMinor: Math.abs(delta),
    }, context);
  }
  if (account && action.type !== 'delete_account') {
    if (['credit_account', 'debit_account'].includes(action.type)) {
      return executeAdminMoneyAction(client, action, context);
    }
    const status = action.type === 'block_account' ? 'blocked' : 'active';
    const updated = await client.query('UPDATE accounts SET status=$2 WHERE id=$1 AND status=$3 RETURNING id',
      [action.accountId, status, status === 'active' ? 'blocked' : 'active']);
    if (!updated.rowCount) throw new AdminError('ACTION_NOT_APPLICABLE', 409);
    return;
  }

  // Use the ledger's account lock order so closure and any concurrent transfer
  // observe either the active account or the completed closure.
  await lockOwnedAccounts(client, ownerId);
  if (action.type === 'delete_account') return closeAccount(client, ownerId, action.accountId);
  if (action.type === 'delete_user') {
    await client.query("UPDATE accounts SET status='closed', is_primary=false WHERE user_id=$1", [ownerId]);
    await client.query(`UPDATE users SET blocked=true, deleted_at=now(), role='client', phone=NULL,
      username='@deleted:' || id::text, first_name='', last_name='', password_hash='' WHERE id=$1`, [ownerId]);
    await client.query('DELETE FROM sessions WHERE user_id=$1', [ownerId]);
    await client.query('DELETE FROM auth_challenges WHERE user_id=$1', [ownerId]);
    await client.query('DELETE FROM saved_recipients WHERE user_id=$1', [ownerId]);
    await client.query('DELETE FROM user_avatars WHERE user_id=$1', [ownerId]);
    await client.query('DELETE FROM client_goals WHERE user_id=$1', [ownerId]);
    return;
  }

  if (action.type === 'block_client') await client.query('UPDATE users SET blocked=true WHERE id=$1', [ownerId]);
  if (action.type === 'change_role') await client.query('UPDATE users SET role=$2 WHERE id=$1', [ownerId, action.newRole]);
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
