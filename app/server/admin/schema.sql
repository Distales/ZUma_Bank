-- Apply through the shared migration runner. Actor UUIDs refer to the shared
-- user model through resolveActor; add FKs when that schema is integrated.
CREATE SCHEMA IF NOT EXISTS admin_module;
CREATE TABLE IF NOT EXISTS admin_module.requests (
  id uuid PRIMARY KEY,
  data jsonb NOT NULL,
  CHECK (data->>'status' IN ('pending','executed','rejected','expired'))
);
CREATE TABLE IF NOT EXISTS admin_module.audit (
  id uuid PRIMARY KEY,
  actor_id uuid NOT NULL,
  action text NOT NULL,
  target_id uuid NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_module.idempotency (
  actor_id uuid NOT NULL,
  scope text NOT NULL,
  key uuid NOT NULL,
  input jsonb NOT NULL,
  result jsonb NOT NULL,
  PRIMARY KEY(actor_id,scope,key)
);
CREATE SCHEMA IF NOT EXISTS developer_private;
CREATE TABLE IF NOT EXISTS developer_private.audit (
  id uuid PRIMARY KEY,
  actor_id uuid NOT NULL,
  action jsonb NOT NULL,
  operation_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL
);
REVOKE ALL ON SCHEMA developer_private FROM PUBLIC;
REVOKE ALL ON developer_private.audit FROM PUBLIC;
