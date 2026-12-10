import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import express from 'express';
import { ServiceError } from '../auth-service.mjs';
import { calculateProduct, productCatalog, productDate, productTerms } from '../product-calculations.mjs';

const pageSize = 20;
const columns = "id, created_at, to_char(start_date, 'YYYY-MM-DD') AS start_date, terms, rate";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validateUuid(value) {
  if (typeof value !== 'string' || !uuid.test(value)) throw new ServiceError('VALIDATION_FAILED', 422);
}

function application(row, asOfDate) {
  return {
    id: row.id,
    createdAt: row.created_at,
    ...calculateProduct(row.terms, row.rate, row.start_date, asOfDate),
  };
}

export function createProductsRouter({ pool, now = () => new Date() }) {
  const router = express.Router();

  router.get('/catalog', (_req, res) => {
    res.json({ items: productCatalog });
  });

  router.post('/quote', (req, res) => {
    const { terms, rate } = productTerms(req.body);
    res.json(calculateProduct(terms, rate, productDate(now())));
  });

  router.get('/applications', async (req, res) => {
    const { before } = req.query;
    if (before !== undefined) validateUuid(before);
    const { rows } = await pool.query(
      `SELECT ${columns} FROM learning_product_applications
        WHERE user_id=$1 AND ($2::uuid IS NULL OR (created_at, id) < (
          SELECT created_at, id FROM learning_product_applications WHERE user_id=$1 AND id=$2
        ))
        ORDER BY created_at DESC, id DESC LIMIT $3`,
      [req.user.id, before ?? null, pageSize + 1],
    );
    const asOfDate = productDate(now());
    const items = rows.slice(0, pageSize).map(row => {
      const { schedule, ...summary } = application(row, asOfDate);
      return summary;
    });
    res.json({ items, nextCursor: rows.length > pageSize ? items.at(-1).id : null });
  });

  router.get('/applications/:id', async (req, res) => {
    const { id } = req.params;
    validateUuid(id);
    const { rows: [row] } = await pool.query(
      `SELECT ${columns} FROM learning_product_applications WHERE user_id=$1 AND id=$2`,
      [req.user.id, id],
    );
    if (!row) throw new ServiceError('REQUEST_NOT_FOUND', 404);
    res.json(application(row, productDate(now())));
  });

  router.post('/applications', async (req, res) => {
    const key = req.get('Idempotency-Key');
    validateUuid(key);
    const userId = req.user.id;
    const existing = async () => {
      const { rows: [row] } = await pool.query(
        `SELECT ${columns} FROM learning_product_applications WHERE user_id=$1 AND idempotency_key=$2`,
        [userId, key],
      );
      return row;
    };

    const createdAt = now();
    const startDate = productDate(createdAt);
    let row = await existing();
    if (!row) {
      const { terms, rate } = productTerms(req.body);
      const { rows } = await pool.query(
        `INSERT INTO learning_product_applications (id, user_id, idempotency_key, created_at, start_date, terms, rate)
          VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (user_id, idempotency_key) DO NOTHING
          RETURNING ${columns}`,
        [randomUUID(), userId, key, createdAt, startDate, terms, rate],
      );
      row = rows[0] ?? await existing();
    }
    if (!isDeepStrictEqual(row?.terms, req.body)) throw new ServiceError('IDEMPOTENCY_CONFLICT', 409);
    res.status(201).json(application(row, startDate));
  });

  return router;
}
