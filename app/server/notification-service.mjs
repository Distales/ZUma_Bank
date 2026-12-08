import { setTimeout as delay } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { ServiceError } from './auth-service.mjs';

const maxPosition = 9_223_372_036_854_775_807n;

function parseQuery(query) {
  if (Object.keys(query).some(key => key !== 'cursor' && key !== 'waitSeconds')) {
    throw new ServiceError('VALIDATION_FAILED', 422);
  }
  const { cursor, waitSeconds = '20' } = query;
  if (cursor !== undefined && (typeof cursor !== 'string' || !/^(0|[1-9]\d{0,18})$/.test(cursor) ||
      BigInt(cursor) > maxPosition)) {
    throw new ServiceError('VALIDATION_FAILED', 422);
  }
  if (typeof waitSeconds !== 'string' || !/^(?:[0-9]|1[0-9]|20)$/.test(waitSeconds)) {
    throw new ServiceError('VALIDATION_FAILED', 422);
  }
  return { cursor, waitMs: Number(waitSeconds) * 1000 };
}

function page(rows, cursor, initial) {
  const nextCursor = (initial ? rows[0] : rows.at(-1))?.position ?? cursor ?? '0';
  if (!initial) rows.reverse();
  const items = rows.map(row => ({
    id: row.id,
    type: 'transfer_received',
    operationId: row.operation_id,
    createdAt: row.created_at.toISOString(),
  }));
  return { items, nextCursor };
}

export function createNotificationService(pool) {
  const active = new Map();
  return async function poll(userId, query, signal) {
    const { cursor, waitMs } = parseQuery(query);
    const initial = cursor === undefined;
    const current = active.get(userId) ?? 0;
    if (current >= 3) throw new ServiceError('RATE_LIMITED', 429);
    active.set(userId, current + 1);
    try {
      const deadline = performance.now() + waitMs;
      for (;;) {
        signal.throwIfAborted();
        const { rows } = initial
          ? await pool.query('SELECT * FROM transfer_notifications WHERE user_id=$1 ORDER BY position DESC LIMIT 30', [userId])
          : await pool.query('SELECT * FROM transfer_notifications WHERE user_id=$1 AND position>$2 ORDER BY position LIMIT 30', [userId, cursor]);
        const remaining = deadline - performance.now();
        if (initial || rows.length || remaining <= 0) return page(rows, cursor, initial);
        // The next query uses its own connection and snapshot. No transaction sits open while waiting.
        await delay(Math.min(900, remaining), undefined, { signal });
      }
    } finally {
      const remaining = active.get(userId) - 1;
      if (remaining) active.set(userId, remaining);
      else active.delete(userId);
    }
  };
}
