import { setTimeout as delay } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { ServiceError } from './auth-service.mjs';

const maxPosition = 9_223_372_036_854_775_807n;

function validPosition(value) {
  return typeof value === 'string' && /^(0|[1-9]\d{0,18})$/.test(value) && BigInt(value) <= maxPosition;
}

function parseQuery(query) {
  if (Object.keys(query).some(key => !['cursor', 'waitSeconds', 'readThrough'].includes(key))) {
    throw new ServiceError('VALIDATION_FAILED', 422);
  }
  const { cursor, readThrough, waitSeconds = '20' } = query;
  if ([cursor, readThrough].some(value => value !== undefined && !validPosition(value))) {
    throw new ServiceError('VALIDATION_FAILED', 422);
  }
  if (typeof waitSeconds !== 'string' || !/^(?:[0-9]|1[0-9]|20)$/.test(waitSeconds)) {
    throw new ServiceError('VALIDATION_FAILED', 422);
  }
  return { cursor, readThrough, waitMs: Number(waitSeconds) * 1000 };
}

function page(rows, cursor, initial, readThrough, latestCursor) {
  const nextCursor = (initial ? rows[0] : rows.at(-1))?.position ?? cursor ?? '0';
  if (!initial) rows.reverse();
  const items = rows.map(row => ({
    id: row.id,
    type: 'transfer_received',
    operationId: row.operation_id,
    createdAt: row.created_at.toISOString(),
    senderName: row.sender_display_name,
    amountMinor: Number(row.amount_minor),
    currency: 'KZT',
  }));
  return { items, nextCursor, readThrough, latestCursor };
}

export function createNotificationService(pool) {
  const active = new Map();
  async function poll(userId, query, signal) {
    const { cursor, readThrough: knownReadThrough, waitMs } = parseQuery(query);
    const initial = cursor === undefined;
    const order = initial ? 'DESC' : 'ASC';
    const current = active.get(userId) ?? 0;
    if (current >= 3) throw new ServiceError('RATE_LIMITED', 429);
    active.set(userId, current + 1);
    try {
      const deadline = performance.now() + waitMs;
      for (;;) {
        signal.throwIfAborted();
        const { rows } = await pool.query(
          `WITH events AS (
             SELECT n.id, n.position, n.operation_id, n.created_at, o.sender_display_name, o.amount_minor
             FROM transfer_notifications n JOIN bank_operations o ON o.id = n.operation_id
             WHERE n.user_id = $1 AND ($2::bigint IS NULL OR n.position > $2)
             ORDER BY n.position ${order} LIMIT 30
           )
           SELECT events.*, COALESCE(r.read_through, 0) AS read_through, COALESCE(p.position, 0) AS latest_cursor
           FROM (SELECT $1::uuid AS user_id) recipient
           LEFT JOIN notification_read_state r USING (user_id)
           LEFT JOIN notification_positions p USING (user_id)
           LEFT JOIN events ON true ORDER BY events.position ${order}`,
          [userId, cursor ?? null],
        );
        const { read_through: readThrough, latest_cursor: latestCursor } = rows[0];
        const events = rows[0].id ? rows : [];
        const remaining = deadline - performance.now();
        if (initial || events.length || remaining <= 0 || (knownReadThrough !== undefined && knownReadThrough !== readThrough)) {
          return page(events, cursor, initial, readThrough, latestCursor);
        }
        // The next query uses its own connection and snapshot. No transaction sits open while waiting.
        await delay(Math.min(900, remaining), undefined, { signal });
      }
    } finally {
      const remaining = active.get(userId) - 1;
      if (remaining) active.set(userId, remaining);
      else active.delete(userId);
    }
  }

  poll.markRead = async (userId, body) => {
    if (!body || Object.keys(body).some(key => key !== 'throughCursor') || !validPosition(body.throughCursor)) {
      throw new ServiceError('VALIDATION_FAILED', 422);
    }
    const { throughCursor } = body;
    if (throughCursor === '0') {
      const { rows } = await pool.query('SELECT read_through FROM notification_read_state WHERE user_id = $1', [userId]);
      return { readThrough: rows[0]?.read_through ?? '0' };
    }
    const { rows } = await pool.query(
      `INSERT INTO notification_read_state (user_id, read_through)
       SELECT user_id, position FROM transfer_notifications WHERE user_id = $1 AND position = $2
       ON CONFLICT (user_id) DO UPDATE
       SET read_through = GREATEST(notification_read_state.read_through, EXCLUDED.read_through)
       RETURNING read_through`,
      [userId, throughCursor],
    );
    if (!rows.length) throw new ServiceError('VALIDATION_FAILED', 422);
    return { readThrough: rows[0].read_through };
  };
  return poll;
}
