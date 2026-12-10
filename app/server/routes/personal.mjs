import express from 'express';
import { randomUUID } from 'node:crypto';
import { ServiceError } from '../auth-service.mjs';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const pngMagic = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const validGoalId = (value) => uuid.test(value) && value.length === 36;

function validateAvatar(image) {
  if (!Buffer.isBuffer(image) || image.length < 45 || !image.subarray(0, 8).equals(pngMagic)
      || image.readUInt32BE(8) !== 13 || image.toString('ascii', 12, 16) !== 'IHDR'
      || image.readUInt32BE(16) !== 192 || image.readUInt32BE(20) !== 192
      || image.toString('ascii', image.length - 8, image.length - 4) !== 'IEND') {
    throw new ServiceError('INVALID_AVATAR', 422);
  }
}

export function createPersonalRouter({ pool, session, clientOnly }) {
  const router = express.Router();
  router.get('/goals', session, clientOnly, async (req, res) => {
    const { rows } = await pool.query(
      'SELECT id,title,completed FROM client_goals WHERE user_id=$1 ORDER BY created_at,id', [req.user.id],
    );
    res.json({ items: rows });
  });
  router.post('/goals', session, clientOnly, async (req, res) => {
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    if (!title || title.length > 120 || Object.keys(req.body).length !== 1) throw new ServiceError('VALIDATION_FAILED', 422);
    const { rows } = await pool.query(
      "INSERT INTO client_goals(id,user_id,title) SELECT $1,id,$3 FROM users WHERE id=$2 AND role='client' AND NOT blocked FOR SHARE RETURNING id,title,completed",
      [randomUUID(), req.user.id, title],
    );
    if (!rows.length) throw new ServiceError('SESSION_REQUIRED', 401);
    res.status(201).json(rows[0]);
  });
  router.patch('/goals/:id', session, clientOnly, async (req, res) => {
    if (!validGoalId(req.params.id) || typeof req.body?.completed !== 'boolean' || Object.keys(req.body).length !== 1) {
      throw new ServiceError('VALIDATION_FAILED', 422);
    }
    const { rows } = await pool.query(
      'UPDATE client_goals SET completed=$1 WHERE user_id=$2 AND id=$3 RETURNING id,title,completed',
      [req.body.completed, req.user.id, req.params.id],
    );
    if (!rows.length) throw new ServiceError('GOAL_NOT_FOUND', 404);
    res.json(rows[0]);
  });
  router.delete('/goals/:id', session, clientOnly, async (req, res) => {
    if (!validGoalId(req.params.id)) throw new ServiceError('VALIDATION_FAILED', 422);
    const { rowCount } = await pool.query('DELETE FROM client_goals WHERE user_id=$1 AND id=$2', [req.user.id, req.params.id]);
    if (!rowCount) throw new ServiceError('GOAL_NOT_FOUND', 404);
    res.status(204).end();
  });
  router.get('/me/avatar', session, async (req, res) => {
    const { rows } = await pool.query('SELECT image FROM user_avatars WHERE user_id=$1', [req.user.id]);
    if (!rows.length) return res.status(204).end();
    res.type('image/png').send(rows[0].image);
  });
  router.put('/me/avatar', session, express.raw({ type: 'image/png', limit: '256kb' }), async (req, res) => {
    if (!req.is('image/png')) throw new ServiceError('INVALID_AVATAR', 422);
    validateAvatar(req.body);
    const { rowCount } = await pool.query(
      'INSERT INTO user_avatars(user_id,image) SELECT id,$2 FROM users WHERE id=$1 AND NOT blocked FOR SHARE ON CONFLICT (user_id) DO UPDATE SET image=excluded.image',
      [req.user.id, req.body],
    );
    if (!rowCount) throw new ServiceError('SESSION_REQUIRED', 401);
    res.status(204).end();
  });
  return router;
}
