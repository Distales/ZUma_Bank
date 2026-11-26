import { inTransaction } from './db.mjs';

// Keep expired challenges for 24 hours so a user gets CODE_EXPIRED rather than
// INVALID_CODE. Afterwards remove temporary registration hashes and metadata.
export async function cleanupExpired(pool) {
  await inTransaction(pool, async (client) => {
    await client.query('DELETE FROM sessions WHERE expires_at <= clock_timestamp()');
    await client.query("DELETE FROM auth_challenges WHERE expires_at <= clock_timestamp() - interval '24 hours'");
    await client.query('DELETE FROM auth_rate_limits WHERE expires_at <= clock_timestamp()');
  });
}
