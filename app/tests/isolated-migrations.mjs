import { loadMigrations } from '../server/migrations.mjs';

// Schema-local test fixtures have their own copies of the two service namespaces.
export async function isolatedMigrations(schema) {
  const migrations = await loadMigrations(new URL('../server/migrations/', import.meta.url));
  return migrations.map(migration => ({
    ...migration,
    sql: migration.sql
      .replace(/\bpublic\./g, schema + '.')
      .replace(/\badmin_module\b/g, schema + '_admin')
      .replace(/\bdeveloper_private\b/g, schema + '_private'),
  }));
}
