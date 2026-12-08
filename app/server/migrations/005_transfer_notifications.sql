-- Keep the cursor ordered by commit for each recipient, including concurrent senders.
LOCK TABLE account_ledger IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE notification_positions (
  user_id uuid PRIMARY KEY REFERENCES users(id),
  position bigint NOT NULL CHECK (position > 0)
);

CREATE TABLE transfer_notifications (
  user_id uuid NOT NULL REFERENCES users(id),
  position bigint NOT NULL CHECK (position > 0),
  id uuid NOT NULL UNIQUE REFERENCES account_ledger(id),
  operation_id uuid NOT NULL REFERENCES bank_operations(id),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, position)
);

INSERT INTO transfer_notifications (user_id, position, id, operation_id, created_at)
SELECT a.user_id, row_number() OVER (PARTITION BY a.user_id ORDER BY l.created_at, l.id),
       l.id, l.operation_id, l.created_at
FROM account_ledger l
JOIN accounts a ON a.id = l.account_id
JOIN bank_operations o ON o.id = l.operation_id
WHERE l.direction = 'credit' AND o.kind = 'transfer' AND o.target_type = 'phone';

INSERT INTO notification_positions (user_id, position)
SELECT user_id, max(position) FROM transfer_notifications GROUP BY user_id;

CREATE FUNCTION record_transfer_notification() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  recipient_id uuid;
  assigned_position bigint;
BEGIN
  SELECT a.user_id INTO recipient_id
  FROM accounts a JOIN bank_operations o ON o.id = NEW.operation_id
  WHERE a.id = NEW.account_id AND o.kind = 'transfer' AND o.target_type = 'phone';
  IF recipient_id IS NOT NULL THEN
    INSERT INTO notification_positions (user_id, position) VALUES (recipient_id, 1)
    ON CONFLICT (user_id) DO UPDATE SET position = notification_positions.position + 1
    RETURNING position INTO assigned_position;

    INSERT INTO transfer_notifications (user_id, position, id, operation_id, created_at)
    VALUES (recipient_id, assigned_position, NEW.id, NEW.operation_id, NEW.created_at);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER account_ledger_transfer_notification AFTER INSERT ON account_ledger
  FOR EACH ROW WHEN (NEW.direction = 'credit') EXECUTE FUNCTION record_transfer_notification();
