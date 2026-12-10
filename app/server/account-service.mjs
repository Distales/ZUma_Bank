import { randomUUID } from 'node:crypto';
import { inTransaction } from './db.mjs';
import { ServiceError } from './auth-service.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function accountJson(a) {
  const balance = Number(a.balance_minor);
  if (!Number.isSafeInteger(balance)) throw new Error('Account balance is outside JSON safe integer range');
  return { id: a.id, accountNumber: a.account_number, currency: a.currency, balanceMinor: balance, isPrimary: a.is_primary, status: a.status, createdAt: a.created_at.toISOString() };
}

// Caller holds the owner row lock, so the first-account grant is issued only once.
export async function openClientAccount(client, userId, recordInitialGrant) {
  const grant = await client.query('SELECT 1 FROM initial_account_grants WHERE user_id=$1', [userId]);
  const first = !grant.rowCount;
  const primary = await client.query('SELECT 1 FROM accounts WHERE user_id=$1 AND is_primary', [userId]);
  const id = randomUUID();
  const amountMinor = first ? 100_000_000 : 0;
  // These demo account numbers are internal references.
  const number = `ZUMA-${id.replaceAll('-', '').toUpperCase()}`;
  const result = await client.query(
    'INSERT INTO accounts(id,user_id,account_number,balance_minor,is_primary) VALUES($1,$2,$3,$4,$5) RETURNING *',
    [id, userId, number, amountMinor, !primary.rowCount],
  );
  if (first) {
    const grantId = randomUUID();
    await client.query('INSERT INTO initial_account_grants(id,user_id,account_id,amount_minor) VALUES($1,$2,$3,$4)', [grantId, userId, id, amountMinor]);
    if (recordInitialGrant) await recordInitialGrant(client, { id: grantId, userId, accountId: id, amountMinor });
  }
  return accountJson(result.rows[0]);
}

// Optional integration hook runs inside the existing transaction after the
// permanent grant record is inserted; it must never commit or change balance.
export function createAccountService(pool, { recordInitialGrant } = {}) {
  return {
    async list(userId, { limit = 25, cursor } = {}) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 100 || (cursor !== undefined && (typeof cursor !== 'string' || !uuid.test(cursor)))) throw new ServiceError('VALIDATION_FAILED', 422);
      const found = await pool.query(`SELECT a.* FROM accounts a JOIN users u ON u.id=a.user_id
        WHERE a.user_id=$1 AND u.role='client' AND NOT u.blocked AND a.status<>'closed'
          AND ($2::uuid IS NULL OR a.id>$2::uuid) ORDER BY a.id LIMIT $3`, [userId, cursor ?? null, limit + 1]);
      const items = found.rows.slice(0, limit);
      return { items: items.map(accountJson), nextCursor: found.rows.length > limit ? items.at(-1).id : null };
    },
    async open(userId, key) {
      if (!uuid.test(key ?? '')) throw new ServiceError('VALIDATION_FAILED', 422);
      return inTransaction(pool, async (client) => {
        // Lock the owner before checking for any account or key: concurrent first
        // openings must not both qualify for the initial grant.
        const user = await client.query('SELECT id,blocked,role FROM users WHERE id=$1 FOR UPDATE', [userId]);
        if (!user.rowCount || user.rows[0].blocked || user.rows[0].role !== 'client') throw new ServiceError('FORBIDDEN', 403);
        const previous = await client.query(`SELECT k.result,a.status FROM account_opening_keys k
          JOIN accounts a ON a.id=k.account_id WHERE k.user_id=$1 AND k.key=$2`, [userId, key]);
        if (previous.rowCount) {
          if (previous.rows[0].status === 'closed') throw new ServiceError('ACCOUNT_NOT_FOUND', 404);
          return previous.rows[0].result;
        }
        const response = await openClientAccount(client, userId, recordInitialGrant);
        await client.query('INSERT INTO account_opening_keys(user_id,key,account_id,result) VALUES($1,$2,$3,$4)', [userId, key, response.id, response]);
        return response;
      });
    },
    async setPrimary(userId, accountId) {
      if (!uuid.test(accountId ?? '')) throw new ServiceError('VALIDATION_FAILED', 422);
      return inTransaction(pool, async (client) => {
        const user = await client.query('SELECT blocked,role FROM users WHERE id=$1 FOR UPDATE', [userId]);
        if (!user.rowCount || user.rows[0].blocked || user.rows[0].role !== 'client') throw new ServiceError('FORBIDDEN', 403);
        const account = await client.query('SELECT * FROM accounts WHERE id=$1 AND user_id=$2 FOR UPDATE', [accountId, userId]);
        if (!account.rowCount) throw new ServiceError('ACCOUNT_NOT_FOUND', 404);
        if (account.rows[0].status !== 'active') throw new ServiceError('ACCOUNT_BLOCKED', 409);
        await client.query('UPDATE accounts SET is_primary=false WHERE user_id=$1 AND is_primary', [userId]);
        const changed = await client.query('UPDATE accounts SET is_primary=true WHERE id=$1 RETURNING *', [accountId]);
        return accountJson(changed.rows[0]);
      });
    },
  };
}
