// Participant 4's service supplies the client from its own transaction.
// Writers changing the user's role or blocked flag must acquire an incompatible
// lock on the same users row for the permission check to remain current.
export async function resolveActor(client, actorId) {
  const result = await client.query('SELECT id, role, blocked FROM users WHERE id=$1 FOR SHARE', [actorId]);
  return result.rows[0] ?? null;
}
