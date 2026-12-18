import { randomUUID } from 'node:crypto';
import { isKazakhstanPhone } from '../shared/phone.mjs';
import { ServiceError } from './auth-service.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;


function fail(code, status = 422) {
  throw new ServiceError(code, status);
}

function validateRecipient(value) {
  const label = typeof value?.label === 'string' ? value.label.trim() : '';
  if (!label || label.length > 80 || !isKazakhstanPhone(value.phone, { allowLegacy: true }) ||
      Object.keys(value).some((key) => !['label', 'phone'].includes(key))) {
    fail('VALIDATION_FAILED');
  }
  return { label, phone: value.phone };
}

function validateId(id) {
  if (typeof id !== 'string' || !uuid.test(id)) fail('VALIDATION_FAILED');
}

export function createRecipientService(pool) {
  return {
    async list(userId, { limit = 25, cursor } = {}) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) fail('VALIDATION_FAILED');
      if (cursor !== undefined) validateId(cursor);

      const result = await pool.query(
        'SELECT id,label,phone FROM saved_recipients WHERE user_id=$1 AND ($2::uuid IS NULL OR id>$2) ORDER BY id LIMIT $3',
        [userId, cursor ?? null, limit + 1],
      );
      const items = result.rows.slice(0, limit);
      return { items, nextCursor: result.rows.length > limit ? items.at(-1).id : null };
    },
    async get(userId, id) {
      validateId(id);
      // The same lookup covers an unknown ID and a contact owned by another client.
      const { rows } = await pool.query(
        'SELECT id,label,phone FROM saved_recipients WHERE id=$1 AND user_id=$2', [id, userId],
      );
      if (!rows.length) fail('RECIPIENT_NOT_FOUND', 404);
      return rows[0];
    },
    async create(userId, value) {
      const { label, phone } = validateRecipient(value);
      const { rows: [user] } = await pool.query('SELECT role,blocked FROM users WHERE id=$1', [userId]);
      if (!user || user.role !== 'client' || user.blocked) fail('FORBIDDEN', 403);
      try {
        const { rows } = await pool.query(
          'INSERT INTO saved_recipients(id,user_id,label,phone) VALUES($1,$2,$3,$4) RETURNING id,label,phone',
          [randomUUID(), userId, label, phone],
        );
        return rows[0];
      } catch (error) {
        if (error.code === '23505') fail('RECIPIENT_ALREADY_SAVED', 409);
        throw error;
      }
    },
    async update(userId, id, value) {
      validateId(id);
      const { label, phone } = validateRecipient(value);
      try {
        const { rows } = await pool.query(
          'UPDATE saved_recipients SET label=$3,phone=$4,updated_at=now() WHERE id=$1 AND user_id=$2 RETURNING id,label,phone',
          [id, userId, label, phone],
        );
        if (rows.length) return rows[0];
      } catch (error) {
        if (error.code === '23505') fail('RECIPIENT_ALREADY_SAVED', 409);
        throw error;
      }
      fail('RECIPIENT_NOT_FOUND', 404);
    },
    async remove(userId, id) {
      validateId(id);
      const result = await pool.query('DELETE FROM saved_recipients WHERE id=$1 AND user_id=$2', [id, userId]);
      if (!result.rowCount) fail('RECIPIENT_NOT_FOUND', 404);
    },
  };
}
