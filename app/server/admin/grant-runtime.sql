-- Run as the migration owner after creating the zuma_runtime login in PostgreSQL.
GRANT USAGE ON SCHEMA public, admin_module, developer_private TO zuma_runtime;

GRANT SELECT, INSERT, UPDATE ON users, accounts, account_opening_keys, initial_account_grants,
  bank_operations, notification_positions TO zuma_runtime;
GRANT SELECT, INSERT ON account_ledger, transfer_notifications TO zuma_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON sessions, auth_challenges, auth_rate_limits, saved_recipients TO zuma_runtime;

GRANT SELECT, INSERT, UPDATE ON admin_module.requests TO zuma_runtime;
GRANT SELECT, INSERT ON admin_module.audit, admin_module.idempotency TO zuma_runtime;
GRANT INSERT ON developer_private.audit TO zuma_runtime;
