import { createDatabase } from '../db.mjs';
import { ensureSuperadmin } from '../admin-adapters.mjs';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const { pool } = createDatabase(process.env.DATABASE_URL, { ssl: process.env.DATABASE_SSL === 'true' });
try {
  const buffers = [];
  for await (const chunk of process.stdin) buffers.push(chunk);
  const input = JSON.parse(Buffer.concat(buffers).toString('utf8'));
  const created = await ensureSuperadmin(pool, input);
  console.log(created ? 'Суперадмин создан' : 'Суперадмин уже существует');
} catch (error) {
  console.error('Не удалось создать Суперадмина:', error.code ?? 'BOOTSTRAP_FAILED');
  process.exitCode = 1;
} finally {
  await pool.end();
}
