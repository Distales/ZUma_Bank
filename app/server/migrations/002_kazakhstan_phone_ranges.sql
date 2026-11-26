-- ITU assigns +7 0xx, +7 6xx and +7 7xx exclusively to Kazakhstan.
-- Shared ranges are deliberately not inferred from prefix alone.
ALTER TABLE users DROP CONSTRAINT users_phone_check;
ALTER TABLE users ADD CONSTRAINT users_phone_check CHECK (phone ~ '^\+7[067][0-9]{9}$');
