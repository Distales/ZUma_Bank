import { createHash, randomUUID } from 'node:crypto';
import { inTransaction } from './db.mjs';
import { ServiceError } from './auth-service.mjs';
import { isKazakhstanPhone } from '../shared/phone.mjs';

const MAX = Number.MAX_SAFE_INTEGER;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail = (code, status = 422) => {
  throw new ServiceError(code, status);
};
const jsonInt = (value) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new Error('Money value outside JSON safe integer range');
  return n;
};

export function calculateFee(amountMinor, targetType) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 1 || amountMinor > MAX) fail('VALIDATION_FAILED');
  if (targetType === 'own_account') return 0;
  if (targetType !== 'phone') fail('VALIDATION_FAILED');
  if (amountMinor <= 10_000_000) return 0;
  if (amountMinor <= 50_000_000) return 15_000;
  // 0.2% of the entire amount, rounded half-up to one tiyn.
  return Number((BigInt(amountMinor) * 2n + 500n) / 1000n);
}

function validateDraft(draft) {
  if (
    !draft ||
    Object.keys(draft).some((k) => !['sourceAccountId', 'target', 'amountMinor'].includes(k)) ||
    !uuid.test(draft.sourceAccountId ?? '') ||
    !Number.isSafeInteger(draft.amountMinor) ||
    draft.amountMinor < 1 ||
    draft.amountMinor > MAX ||
    !draft.target ||
    !['phone', 'own_account'].includes(draft.target.type)
  )
    fail('VALIDATION_FAILED');
  if (
    draft.target.type === 'phone' &&
    (Object.keys(draft.target).some((k) => !['type', 'phone'].includes(k)) || !isKazakhstanPhone(draft.target.phone, { allowLegacy: true }))
  )
    fail('VALIDATION_FAILED');
  if (
    draft.target.type === 'own_account' &&
    (Object.keys(draft.target).some((k) => !['type', 'accountId'].includes(k)) ||
      !uuid.test(draft.target.accountId ?? ''))
  )
    fail('VALIDATION_FAILED');
}

function receiptDirection(row) {
  if (row.kind !== 'transfer') return row.direction;
  if (row.target_type === 'own_account') return 'own_account';
  return row.direction === 'credit' ? 'incoming' : 'outgoing';
}

function quote(amountMinor, targetType) {
  const feeMinor = calculateFee(amountMinor, targetType);
  if (amountMinor + feeMinor > MAX) fail('VALIDATION_FAILED');
  return { currency: 'KZT', amountMinor, feeMinor, totalDebitMinor: amountMinor + feeMinor };
}

async function resolveAccounts(client, userId, draft) {
  const owner = await client.query('SELECT id,phone,role,blocked FROM users WHERE id=$1', [userId]);
  if (!owner.rowCount || owner.rows[0].blocked || owner.rows[0].role !== 'client') fail('FORBIDDEN', 403);
  const sourceResult = await client.query(
    'SELECT * FROM accounts WHERE id=$1 AND user_id=$2',
    [draft.sourceAccountId, userId],
  );
  if (!sourceResult.rowCount) fail('ACCOUNT_NOT_FOUND', 404);
  const source = sourceResult.rows[0];
  if (source.status !== 'active') fail('ACCOUNT_BLOCKED', 409);
  let target;
  if (draft.target.type === 'own_account') {
    if (draft.target.accountId === source.id) fail('SAME_ACCOUNT');
    const found = await client.query('SELECT * FROM accounts WHERE id=$1 AND user_id=$2', [
      draft.target.accountId,
      userId,
    ]);
    if (!found.rowCount) fail('ACCOUNT_NOT_FOUND', 404);
    target = found.rows[0];
    if (target.status !== 'active') fail('ACCOUNT_BLOCKED', 409);
  } else {
    if (draft.target.phone === owner.rows[0].phone) fail('SELF_PHONE_TRANSFER');
    const found = await client.query(
      `SELECT a.*, concat_ws(' ', u.first_name, u.last_name) AS recipient_name
      FROM users u JOIN accounts a ON a.user_id=u.id
      WHERE u.phone=$1 AND u.role='client' AND NOT u.blocked AND a.is_primary`,
      [draft.target.phone],
    );
    if (!found.rowCount) {
      const exists = await client.query("SELECT id FROM users WHERE phone=$1 AND role='client' AND NOT blocked", [
        draft.target.phone,
      ]);
      if (!exists.rowCount) fail('RECIPIENT_NOT_FOUND', 404);
      fail('RECIPIENT_NO_PRIMARY_ACCOUNT', 409);
    }
    target = found.rows[0];
    if (target.status !== 'active') fail('ACCOUNT_BLOCKED', 409);
  }
  return { source, target };
}

// PostgreSQL has already aborted a deadlocked transaction. Never retry a network
// or commit error here: the client can safely replay it with the original key.
async function postTransfer(pool, work) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await inTransaction(pool, work);
    } catch (error) {
      if (error.code !== '40P01' || attempt >= 3) throw error;
    }
  }
}

export function createTransferService(pool) {
  return {
    async quote(userId, draft) {
      validateDraft(draft);
      return inTransaction(pool, async (client) => {
        const { source, target } = await resolveAccounts(client, userId, draft);
        const q = quote(draft.amountMinor, draft.target.type);
        if (jsonInt(source.balance_minor) < q.totalDebitMinor) fail('INSUFFICIENT_FUNDS', 409);
        if (draft.target.type === 'phone') {
          const { rows: [avatar] } = await client.query('SELECT image FROM user_avatars WHERE user_id=$1', [target.user_id]);
          q.recipient = {
            name: target.recipient_name,
            avatar: avatar ? `data:image/png;base64,${Buffer.from(avatar.image).toString('base64')}` : null,
          };
        }
        return q;
      });
    },
    async create(userId, draft, expectedFeeMinor, key) {
      validateDraft(draft);
      if (!uuid.test(key ?? '') || !Number.isSafeInteger(expectedFeeMinor) || expectedFeeMinor < 0)
        fail('VALIDATION_FAILED');
      const fingerprint = createHash('sha256').update(JSON.stringify({ draft, expectedFeeMinor })).digest('hex');
      return postTransfer(pool, async (client) => {
        // A→B and B→A lock the same owners, then the same accounts, in UUID order.
        // NO KEY UPDATE also allows the notification trigger to check its user FK.
        await client.query(
          'SELECT id FROM users WHERE id=$1 OR phone=$2 ORDER BY id FOR NO KEY UPDATE',
          [userId, draft.target.phone ?? null],
        );
        const prior = await client.query(
          'SELECT request_fingerprint,response FROM bank_operations WHERE idempotency_scope=$1 AND idempotency_key=$2',
          [`transfer:${userId}`, key],
        );
        if (prior.rowCount) {
          if (prior.rows[0].request_fingerprint !== fingerprint) fail('IDEMPOTENCY_CONFLICT', 409);
          return prior.rows[0].response;
        }
        let { source, target } = await resolveAccounts(client, userId, draft);
        const recipientName = target.recipient_name;
        const q = quote(draft.amountMinor, draft.target.type);
        if (q.feeMinor !== expectedFeeMinor) fail('QUOTE_CHANGED', 409);
        const current = await client.query('SELECT * FROM accounts WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE', [
          [source.id, target.id],
        ]);
        const byId = new Map(current.rows.map((account) => [account.id, account]));
        source = byId.get(source.id);
        target = byId.get(target.id);
        if (!source || !target) fail('ACCOUNT_NOT_FOUND', 404);
        if (source.status !== 'active' || target.status !== 'active') fail('ACCOUNT_BLOCKED', 409);
        if (draft.target.type === 'phone') {
          const owner = await client.query('SELECT role,blocked FROM users WHERE id=$1', [target.user_id]);
          if (owner.rows[0]?.role !== 'client' || owner.rows[0].blocked) fail('RECIPIENT_NOT_FOUND', 404);
          if (!target.is_primary) fail('QUOTE_CHANGED', 409);
        }
        const id = randomUUID();
        const updatedSource = await client.query(
          'UPDATE accounts SET balance_minor=balance_minor-$2 WHERE id=$1 AND balance_minor >= $2 RETURNING balance_minor',
          [source.id, q.totalDebitMinor],
        );
        if (!updatedSource.rowCount) fail('INSUFFICIENT_FUNDS', 409);
        const updatedTarget = await client.query(
          'UPDATE accounts SET balance_minor=balance_minor+$2 WHERE id=$1 AND balance_minor <= $3 RETURNING balance_minor',
          [target.id, draft.amountMinor, MAX - draft.amountMinor],
        );
        if (!updatedTarget.rowCount) fail('VALIDATION_FAILED');
        const created = await client.query(
          "INSERT INTO bank_operations(id,kind,actor_id,source_account_id,target_account_id,target_type,amount_minor,fee_minor,idempotency_scope,idempotency_key,request_fingerprint) VALUES($1,'transfer',$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING created_at",
          [
            id,
            userId,
            source.id,
            target.id,
            draft.target.type,
            draft.amountMinor,
            q.feeMinor,
            `transfer:${userId}`,
            key,
            fingerprint,
          ],
        );
        await client.query(
          "INSERT INTO account_ledger(id,operation_id,account_id,direction,amount_minor,fee_minor,balance_after_minor,created_at) VALUES($1,$2,$3,'debit',$4,$5,$6,$8),($7,$2,$9,'credit',$4,0,$10,$8)",
          [
            randomUUID(),
            id,
            source.id,
            draft.amountMinor,
            q.feeMinor,
            jsonInt(updatedSource.rows[0].balance_minor),
            randomUUID(),
            created.rows[0].created_at,
            target.id,
            jsonInt(updatedTarget.rows[0].balance_minor),
          ],
        );
        const response = {
          id,
          currency: 'KZT',
          amountMinor: draft.amountMinor,
          feeMinor: q.feeMinor,
          totalDebitMinor: q.totalDebitMinor,
          sourceAccountId: source.id,
          targetType: draft.target.type,
          status: 'completed',
          createdAt: created.rows[0].created_at.toISOString(),
          ...(recipientName ? { recipientName } : {}),
        };
        await client.query('UPDATE bank_operations SET response=$2 WHERE id=$1', [id, response]);
        return response;
      });
    },
    async list(userId, { limit = 25, cursor, accountId } = {}) {
      if (
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > 100 ||
        (cursor !== undefined && !uuid.test(cursor)) ||
        (accountId !== undefined && !uuid.test(accountId))
      )
        fail('VALIDATION_FAILED');
      const owner = await pool.query('SELECT id,role,blocked FROM users WHERE id=$1', [userId]);
      if (!owner.rowCount || owner.rows[0].blocked || owner.rows[0].role !== 'client') fail('FORBIDDEN', 403);
      if (accountId) {
        const owns = await pool.query('SELECT 1 FROM accounts WHERE id=$1 AND user_id=$2', [accountId, userId]);
        if (!owns.rowCount) fail('ACCOUNT_NOT_FOUND', 404);
      }
      const found = await pool.query(
        `SELECT l.*,o.kind,o.status,o.target_type,o.created_at AS operation_created_at,
          o.sender_display_name,o.recipient_display_name,o.source_account_last4,o.target_account_last4,
          o.fee_minor AS operation_fee_minor
        FROM account_ledger l JOIN accounts a ON a.id=l.account_id JOIN bank_operations o ON o.id=l.operation_id
        WHERE a.user_id=$1 AND ($3::uuid IS NULL OR l.account_id=$3)
          AND ($2::uuid IS NULL OR (o.created_at, l.id) < (
            SELECT op.created_at, entry.id
            FROM account_ledger entry
            JOIN bank_operations op ON op.id=entry.operation_id
            JOIN accounts owner ON owner.id=entry.account_id
            WHERE entry.id=$2 AND owner.user_id=$1 AND ($3::uuid IS NULL OR entry.account_id=$3)
          ))
        ORDER BY o.created_at DESC, l.id DESC LIMIT $4`,
        [userId, cursor ?? null, accountId ?? null, limit + 1],
      );
      const rows = found.rows.slice(0, limit);
      return {
        items: rows.map((r) => ({
          id: r.id,
          operationId: r.operation_id,
          accountId: r.account_id,
          kind: r.kind,
          direction: r.direction,
          currency: 'KZT',
          amountMinor: jsonInt(r.amount_minor),
          feeMinor: jsonInt(r.fee_minor),
          balanceAfterMinor: jsonInt(r.balance_after_minor),
          status: r.status,
          createdAt: r.operation_created_at.toISOString(),
          receipt: {
            direction: receiptDirection(r),
            senderName: r.sender_display_name,
            recipientName: r.recipient_display_name,
            sourceAccountLast4: r.source_account_last4,
            targetAccountLast4: r.target_account_last4,
            feeMinor: jsonInt(r.operation_fee_minor),
          },
        })),
        nextCursor: found.rows.length > limit ? rows.at(-1).id : null,
      };
    },
  };
}

// The account service credits the balance. This hook records the matching history entry.
export async function recordInitialGrant(client, { id, userId, accountId, amountMinor }) {
  const inserted = await client.query(
    `INSERT INTO bank_operations(id,kind,actor_id,target_account_id,amount_minor)
    VALUES($1,'opening_credit',$2,$3,$4) ON CONFLICT(id) DO NOTHING RETURNING id`,
    [id, userId, accountId, amountMinor],
  );
  if (!inserted.rowCount) return;
  const account = await client.query('SELECT balance_minor,created_at FROM accounts WHERE id=$1 AND user_id=$2', [
    accountId,
    userId,
  ]);
  if (!account.rowCount) throw new Error('Opening grant account missing');
  await client.query(
    `INSERT INTO account_ledger(id,operation_id,account_id,direction,amount_minor,fee_minor,balance_after_minor,created_at)
    VALUES($1,$2,$3,'credit',$4,0,$5,$6)`,
    [randomUUID(), id, accountId, amountMinor, jsonInt(account.rows[0].balance_minor), account.rows[0].created_at],
  );
}

// The approval workflow owns the transaction that includes the balance change and audit.
export async function executeAdminMoneyAction(client, action, { operationId, actorId }) {
  if (!['credit_account', 'debit_account'].includes(action?.type)) fail('ACTION_NOT_APPLICABLE', 422);
  if (!uuid.test(operationId ?? '')) fail('VALIDATION_FAILED');
  const existing = await client.query('SELECT id FROM bank_operations WHERE id=$1', [operationId]);
  if (existing.rowCount) return;
  const account = await client.query(
    "SELECT a.* FROM accounts a JOIN users u ON u.id=a.user_id WHERE a.id=$1 AND a.status='active' AND u.role='client' AND NOT u.blocked FOR UPDATE OF a",
    [action.accountId],
  );
  if (!account.rowCount) fail('ACCOUNT_NOT_FOUND', 404);
  if (!Number.isSafeInteger(action.amountMinor) || action.amountMinor < 1) fail('VALIDATION_FAILED');
  const delta = action.type === 'credit_account' ? action.amountMinor : -action.amountMinor;
  const changed = await client.query(
    'UPDATE accounts SET balance_minor=balance_minor+$2 WHERE id=$1 AND balance_minor+$2 BETWEEN 0 AND $3 RETURNING balance_minor',
    [action.accountId, delta, MAX],
  );
  if (!changed.rowCount) fail(action.type === 'debit_account' ? 'INSUFFICIENT_FUNDS' : 'VALIDATION_FAILED', 409);
  const direction = delta > 0 ? 'credit' : 'debit';
  await client.query(
    'INSERT INTO bank_operations(id,kind,actor_id,target_account_id,amount_minor) VALUES($1,$2,$3,$4,$5)',
    [
      operationId,
      action.type === 'credit_account' ? 'manual_credit' : 'manual_debit',
      actorId,
      action.accountId,
      action.amountMinor,
    ],
  );
  await client.query(
    `INSERT INTO account_ledger(id,operation_id,account_id,direction,amount_minor,fee_minor,balance_after_minor)
    VALUES($1,$2,$3,$4,$5,0,$6)`,
    [
      randomUUID(),
      operationId,
      action.accountId,
      direction,
      action.amountMinor,
      jsonInt(changed.rows[0].balance_minor),
    ],
  );
}
