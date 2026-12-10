CREATE TABLE notification_read_state (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  read_through bigint NOT NULL CHECK (read_through > 0)
);

ALTER TABLE bank_operations
  ADD COLUMN sender_display_name text,
  ADD COLUMN recipient_display_name text,
  ADD COLUMN source_account_last4 varchar(4),
  ADD COLUMN target_account_last4 varchar(4);

CREATE FUNCTION capture_bank_operation_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  source_id uuid;
  target_id uuid;
BEGIN
  source_id := CASE WHEN NEW.kind = 'manual_debit' THEN NEW.target_account_id ELSE NEW.source_account_id END;
  target_id := CASE WHEN NEW.kind <> 'manual_debit' THEN NEW.target_account_id END;

  SELECT NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), ''),
         CASE WHEN length(a.account_number) > 4 THEN right(a.account_number, 4) END
  INTO NEW.sender_display_name, NEW.source_account_last4
  FROM accounts a JOIN users u ON u.id = a.user_id WHERE a.id = source_id;

  SELECT NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), ''),
         CASE WHEN length(a.account_number) > 4 THEN right(a.account_number, 4) END
  INTO NEW.recipient_display_name, NEW.target_account_last4
  FROM accounts a JOIN users u ON u.id = a.user_id WHERE a.id = target_id;

  RETURN NEW;
END;
$$;

-- Backfill the receipt metadata where the original names were never stored.
CREATE TRIGGER bank_operations_receipt_backfill BEFORE UPDATE ON bank_operations
  FOR EACH ROW EXECUTE FUNCTION capture_bank_operation_receipt();
UPDATE bank_operations SET sender_display_name = NULL;
DROP TRIGGER bank_operations_receipt_backfill ON bank_operations;

CREATE TRIGGER bank_operations_receipt BEFORE INSERT ON bank_operations
  FOR EACH ROW EXECUTE FUNCTION capture_bank_operation_receipt();
