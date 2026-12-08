-- Общая основа участника 2. Имена и поля для интеграции с участниками 3 и 4
-- требуют совместной проверки до применения к общей базе.
CREATE TABLE users (
  id uuid PRIMARY KEY,
  first_name varchar(80) NOT NULL,
  last_name varchar(80) NOT NULL,
  username varchar(64) NOT NULL,
  phone varchar(12) NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'client' CHECK (role IN ('client', 'admin', 'superadmin')),
  blocked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (phone ~ '^\+77[0-9]{9}$')
);
CREATE UNIQUE INDEX users_username_lower_idx ON users (lower(username));

CREATE TABLE accounts (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id),
  account_number varchar(40) NOT NULL UNIQUE,
  currency char(3) NOT NULL DEFAULT 'KZT' CHECK (currency = 'KZT'),
  balance_minor bigint NOT NULL DEFAULT 0 CHECK (balance_minor BETWEEN 0 AND 9007199254740991),
  is_primary boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX accounts_user_idx ON accounts (user_id);
CREATE UNIQUE INDEX accounts_id_user_idx ON accounts (id, user_id);
CREATE UNIQUE INDEX accounts_one_primary_idx ON accounts (user_id) WHERE is_primary;

-- Временная предметная запись стартового начисления: при интеграции участник 3
-- должен включить её в общий журнал без повторного зачисления.
CREATE TABLE initial_account_grants (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL UNIQUE REFERENCES users(id),
  account_id uuid NOT NULL UNIQUE,
  amount_minor bigint NOT NULL CHECK (amount_minor = 100000000),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (account_id, user_id) REFERENCES accounts(id, user_id)
);

-- Сохранение хеша непрозрачного идентификатора сессии вместо самой cookie.
CREATE TABLE sessions (
  token_hash char(64) PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expiry_idx ON sessions (expires_at);

-- Коды и временные данные не являются подтверждением владения телефоном.
-- pending_password_hash уже является bcrypt-хешем, исходный пароль не сохраняется.
CREATE TABLE auth_challenges (
  id uuid PRIMARY KEY,
  purpose text NOT NULL CHECK (purpose IN ('registration', 'password_reset')),
  code_hash char(64) NOT NULL,
  first_name varchar(80),
  last_name varchar(80),
  username varchar(64),
  phone varchar(12) NOT NULL,
  pending_password_hash text,
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_challenges_expiry_idx ON auth_challenges (expires_at);

CREATE TABLE auth_rate_limits (
  bucket_hash char(64) PRIMARY KEY,
  attempts integer NOT NULL CHECK (attempts >= 0),
  expires_at timestamptz NOT NULL
);

CREATE TABLE account_opening_keys (
  user_id uuid NOT NULL REFERENCES users(id),
  key uuid NOT NULL,
  account_id uuid NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key),
  FOREIGN KEY (account_id, user_id) REFERENCES accounts(id, user_id)
);
