-- Simulations are independent of accounts, transfers, and the account ledger.
CREATE TABLE learning_product_applications (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idempotency_key uuid NOT NULL,
  created_at timestamptz NOT NULL,
  start_date date NOT NULL,
  terms jsonb NOT NULL CHECK (jsonb_typeof(terms) = 'object' AND coalesce(terms->>'kind', '') IN ('credit', 'mortgage', 'deposit')),
  rate jsonb NOT NULL CHECK (jsonb_typeof(rate) = 'object'),
  UNIQUE (user_id, idempotency_key)
);

CREATE INDEX learning_product_applications_user_page_idx
  ON learning_product_applications (user_id, created_at DESC, id DESC);
