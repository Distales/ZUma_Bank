import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { inTransaction } from './db.mjs';
import { isKazakhstanPhone } from '../shared/phone.mjs';
import { challengeHash, matchesChallenge, newDemoCode, newSessionToken, sessionHash } from './security.mjs';

export class ServiceError extends Error {
  constructor(code, status) { super(code); this.code = code; this.status = status; }
}

const fail = (code, status = 422) => { throw new ServiceError(code, status); };
const publicUser = (u) => ({ id: u.id, firstName: u.first_name, lastName: u.last_name, username: u.username, phone: u.phone, role: u.role });
const passwordValid = (p) => typeof p === 'string' && Array.from(p).length >= 8 && Buffer.byteLength(p) <= 72;

export function validRegistrationIdentity(input) {
  const validName = value => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 80;
  return validName(input?.firstName) && validName(input?.lastName) &&
    typeof input.username === 'string' && /^[A-Za-z0-9_]{3,64}$/.test(input.username) &&
    isKazakhstanPhone(input.phone) && passwordValid(input.password);
}

export function createAuthService({ pool, challengeSecret, sessionHours = 12 }) {
  async function issueSession(client, userId) {
    const token = newSessionToken();
    await client.query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+($3 * interval '1 hour'))", [sessionHash(token), userId, sessionHours]);
    return token;
  }

  async function startChallenge(purpose, input) {
    if (!isKazakhstanPhone(input.phone, { allowLegacy: purpose === 'password_reset' })) fail('VALIDATION_FAILED');
    let passwordHash = null;
    if (purpose === 'registration') {
      if (!validRegistrationIdentity(input)) fail('VALIDATION_FAILED');
      const exists = await pool.query('SELECT 1 FROM users WHERE lower(username)=lower($1) OR phone=$2', [input.username, input.phone]);
      if (exists.rowCount) fail('IDENTIFIER_UNAVAILABLE', 409);
      passwordHash = await bcrypt.hash(input.password, 12);
    }
    const user = purpose === 'password_reset' ? await pool.query("SELECT id FROM users WHERE phone=$1 AND role='client' AND NOT blocked", [input.phone]) : null;
    const id = randomUUID();
    const code = newDemoCode();
    const result = await pool.query(`INSERT INTO auth_challenges
      (id,purpose,code_hash,first_name,last_name,username,phone,pending_password_hash,user_id,expires_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now()+interval '5 minutes') RETURNING expires_at`,
    [id, purpose, challengeHash(challengeSecret, id, code), input.firstName?.trim() ?? null, input.lastName?.trim() ?? null, input.username ?? null, input.phone, passwordHash, user?.rows[0]?.id ?? null]);
    return { challengeId: id, demoCode: code, expiresAt: result.rows[0].expires_at.toISOString() };
  }

  async function consumeChallenge(id, code, purpose, fn) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id ?? '') || !/^\d{6}$/.test(code ?? '')) fail('VALIDATION_FAILED');
    const result = await inTransaction(pool, async (client) => {
      if (purpose === 'password_reset') {
        // All resets for the same user acquire the user lock before locking
        // individual challenges. Otherwise two valid challenges can each lock
        // their own row and deadlock while invalidating the other's code.
        const owner = await client.query('SELECT user_id FROM auth_challenges WHERE id=$1 AND purpose=$2', [id, purpose]);
        if (owner.rows[0]?.user_id) await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [owner.rows[0].user_id]);
      }
      const found = await client.query('SELECT * FROM auth_challenges WHERE id=$1 AND purpose=$2 FOR UPDATE', [id, purpose]);
      const row = found.rows[0];
      if (!row) return { error: 'INVALID_CODE' };
      if (row.used_at) return { error: 'CODE_USED' };
      // Check actual server time after waiting for the row lock. PostgreSQL's
      // now() is frozen at transaction start and could accept an expired code.
      const time = await client.query('SELECT clock_timestamp() AS current_time');
      if (row.expires_at <= time.rows[0].current_time) return { error: 'CODE_EXPIRED' };
      if (row.attempts >= 5) return { error: 'RATE_LIMITED', status: 429 };
      if (!matchesChallenge(challengeSecret, id, code, row.code_hash) || (purpose === 'password_reset' && !row.user_id)) {
        await client.query('UPDATE auth_challenges SET attempts=attempts+1 WHERE id=$1', [id]);
        return { error: 'INVALID_CODE' };
      }
      const value = await fn(client, row);
      await client.query('UPDATE auth_challenges SET used_at=now(), pending_password_hash=NULL WHERE id=$1', [id]);
      return { value };
    });
    if (result.error) fail(result.error, result.status);
    return result.value;
  }

  return {
    startRegistration: (input) => startChallenge('registration', input),
    startReset: (input) => startChallenge('password_reset', input),
    async verifyRegistration({ challengeId, code }) {
      try {
        return await consumeChallenge(challengeId, code, 'registration', async (client, row) => {
          if (!isKazakhstanPhone(row.phone)) fail('VALIDATION_FAILED');
          const inserted = await client.query(`INSERT INTO users(id,first_name,last_name,username,phone,password_hash)
            VALUES($1,$2,$3,$4,$5,$6) RETURNING *`, [randomUUID(), row.first_name, row.last_name, row.username, row.phone, row.pending_password_hash]);
          return { user: publicUser(inserted.rows[0]), token: await issueSession(client, inserted.rows[0].id) };
        });
      } catch (error) {
        if (error.code === '23505') fail('IDENTIFIER_UNAVAILABLE', 409);
        throw error;
      }
    },
    async finishReset({ challengeId, code, newPassword }) {
      if (!passwordValid(newPassword)) fail('VALIDATION_FAILED');
      const hash = await bcrypt.hash(newPassword, 12);
      return consumeChallenge(challengeId, code, 'password_reset', async (client, row) => {
        const changed = await client.query("UPDATE users SET password_hash=$1 WHERE id=$2 AND role='client' AND NOT blocked RETURNING id", [hash, row.user_id]);
        if (!changed.rowCount) fail('INVALID_CODE');
        await client.query('DELETE FROM sessions WHERE user_id=$1', [row.user_id]);
        await client.query("UPDATE auth_challenges SET used_at=now() WHERE user_id=$1 AND purpose='password_reset' AND used_at IS NULL", [row.user_id]);
      });
    },
    async login({ identifier, password }) {
      if (typeof identifier !== 'string' || typeof password !== 'string' || Buffer.byteLength(password) > 72) fail('VALIDATION_FAILED');
      const found = await pool.query('SELECT * FROM users WHERE lower(username)=lower($1) OR phone=$1', [identifier]);
      const user = found.rows[0];
      // A fixed valid bcrypt hash prevents the missing-user path from skipping hashing.
      const fallback = '$2b$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxJ5JQ7cC5IbGUvVy0uI1eJVX3a';
      const ok = await bcrypt.compare(password, user?.password_hash ?? fallback);
      if (!user || !ok) fail('INVALID_CREDENTIALS', 401);
      if (user.blocked) fail('USER_BLOCKED', 403);
      return inTransaction(pool, async (client) => {
        const current = await client.query('SELECT * FROM users WHERE id=$1 FOR UPDATE', [user.id]);
        if (!current.rowCount || current.rows[0].blocked || current.rows[0].password_hash !== user.password_hash) fail('INVALID_CREDENTIALS', 401);
        return { user: publicUser(current.rows[0]), token: await issueSession(client, user.id) };
      });
    },
    async authenticate(token) {
      if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
      const result = await pool.query(`SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id
        WHERE s.token_hash=$1 AND s.expires_at>now() AND NOT u.blocked`, [sessionHash(token)]);
      return result.rowCount ? publicUser(result.rows[0]) : null;
    },
    async logout(token) { if (token) await pool.query('DELETE FROM sessions WHERE token_hash=$1', [sessionHash(token)]); },
  };
}
