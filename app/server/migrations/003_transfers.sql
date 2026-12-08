-- Append-only business operations and account ledger for participant 3.
CREATE TABLE bank_operations (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('opening_credit','transfer','manual_credit','manual_debit')),
  status text NOT NULL DEFAULT 'completed' CHECK (status = 'completed'),
  actor_id uuid REFERENCES users(id),
  source_account_id uuid REFERENCES accounts(id),
  target_account_id uuid REFERENCES accounts(id),
  target_type text CHECK (target_type IN ('phone','own_account')),
  amount_minor bigint NOT NULL CHECK (amount_minor BETWEEN 1 AND 9007199254740991),
  fee_minor bigint NOT NULL DEFAULT 0 CHECK (fee_minor BETWEEN 0 AND 9007199254740991),
  idempotency_scope text,
  idempotency_key uuid,
  request_fingerprint char(64),
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((idempotency_scope IS NULL) = (idempotency_key IS NULL)),
  UNIQUE (idempotency_scope, idempotency_key)
);
CREATE TABLE account_ledger (
  id uuid PRIMARY KEY,
  operation_id uuid NOT NULL REFERENCES bank_operations(id),
  account_id uuid NOT NULL REFERENCES accounts(id),
  direction text NOT NULL CHECK (direction IN ('credit','debit')),
  amount_minor bigint NOT NULL CHECK (amount_minor BETWEEN 1 AND 9007199254740991),
  fee_minor bigint NOT NULL DEFAULT 0 CHECK (fee_minor BETWEEN 0 AND 9007199254740991),
  balance_after_minor bigint NOT NULL CHECK (balance_after_minor BETWEEN 0 AND 9007199254740991),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX account_ledger_account_cursor_idx ON account_ledger(account_id,id);
CREATE INDEX bank_operations_actor_idx ON bank_operations(actor_id,created_at DESC);
CREATE FUNCTION reject_account_ledger_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'account_ledger is append-only' USING ERRCODE='55000';
END;
$$;
CREATE TRIGGER account_ledger_immutable BEFORE UPDATE OR DELETE ON account_ledger
  FOR EACH ROW EXECUTE FUNCTION reject_account_ledger_mutation();
CREATE TABLE saved_recipients (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label varchar(80) NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 80),
  phone varchar(12) NOT NULL CHECK (phone ~ E'^\\+7[067][0-9]{9}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id,phone)
);
CREATE INDEX saved_recipients_user_idx ON saved_recipients(user_id,id);
