-- Record the historical credit at its original time. The balance immediately
-- after opening was the grant amount, even if the account has since changed.
INSERT INTO bank_operations (id, kind, actor_id, target_account_id, amount_minor, created_at)
SELECT id, 'opening_credit', user_id, account_id, amount_minor, created_at
FROM initial_account_grants
ON CONFLICT (id) DO NOTHING;

INSERT INTO account_ledger
  (id, operation_id, account_id, direction, amount_minor, balance_after_minor, created_at)
SELECT gen_random_uuid(), grant_entry.id, grant_entry.account_id, 'credit',
       grant_entry.amount_minor, grant_entry.amount_minor, grant_entry.created_at
FROM initial_account_grants AS grant_entry
WHERE NOT EXISTS (
  SELECT 1 FROM account_ledger AS entry
  WHERE entry.operation_id = grant_entry.id
    AND entry.account_id = grant_entry.account_id
    AND entry.direction = 'credit'
);
