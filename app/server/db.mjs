import { drizzle } from 'drizzle-orm/node-postgres';
import { eq } from 'drizzle-orm';
import { pgTable, uuid, varchar, text, boolean } from 'drizzle-orm/pg-core';
import pg from 'pg';

export const users = pgTable('users', {
  id: uuid('id').primaryKey(),
  firstName: varchar('first_name', { length: 80 }).notNull(),
  lastName: varchar('last_name', { length: 80 }).notNull(),
  username: varchar('username', { length: 64 }).notNull(),
  phone: varchar('phone', { length: 12 }).notNull(),
  role: text('role').notNull(),
  blocked: boolean('blocked').notNull(),
});

export function createDatabase(databaseUrl, { ssl = false } = {}) {
  const pool = new pg.Pool({ connectionString: databaseUrl, ssl: ssl ? { rejectUnauthorized: true } : undefined });
  const orm = drizzle(pool);
  const loadUser = async (id) => (await orm.select().from(users).where(eq(users.id, id)).limit(1))[0] ?? null;
  return { pool, orm, loadUser };
}

export async function inTransaction(pool, action) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await action(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
