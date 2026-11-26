# Проект схемы базы данных: участник 2

Это первоначальное предложение для согласования с участниками 3 и 4, а не итоговая схема всего банка. Таблицы переводов, получателей и административных решений здесь не объявлены готовыми: их реализация принадлежит соответствующим участникам.

```mermaid
erDiagram
  users ||--o{ accounts : owns
  users ||--o{ sessions : has
  users o|--o{ auth_challenges : resets
  users ||--o{ account_opening_keys : requests
  users ||--o| initial_account_grants : receives
  accounts ||--o| initial_account_grants : credited
  accounts ||--o{ account_opening_keys : identifies
  users {
    uuid id PK
    varchar username UK
    varchar phone UK
    text password_hash
    text role
    boolean blocked
  }
  accounts {
    uuid id PK
    uuid user_id FK
    varchar account_number UK
    bigint balance_minor
    boolean is_primary
    text status
  }
  sessions {
    char token_hash PK
    uuid user_id FK
    timestamptz expires_at
  }
  auth_challenges {
    uuid id PK
    uuid user_id FK
    text purpose
    char code_hash
    timestamptz expires_at
  }
  account_opening_keys {
    uuid user_id PK,FK
    uuid key PK
    uuid account_id FK
  }
  initial_account_grants {
    uuid id PK
    uuid user_id FK
    uuid account_id FK
    bigint amount_minor
  }
```

## Нормализация и ограничения

Каждая строка описывает одну сущность; повторяющиеся счета, сессии и ключи вынесены в отдельные таблицы, а значения колонок атомарны — это основа 1НФ. В таблице с составным ключом `(user_id, key)` сведения о результате относятся ко всему запросу, остальные таблицы используют одноколоночные первичные ключи — это соответствует 2НФ. Имя владельца хранится в `users`, а не копируется в `accounts`; данные сессии не хранятся в профиле. Неключевые атрибуты описывают сущность своего ключа, что соответствует 3НФ для показанных зависимостей. Нормализацию новых таблиц участников 3 и 4 нужно оценить отдельно после согласования.

`balance_minor` — сохранённый текущий остаток, а не замена истории проводок. Он должен обновляться только вместе с общим журналом в одной транзакции; как кэш результата операций он требует контроля согласованности. Денежные правила и журнал ещё согласуются. Частичный индекс гарантирует максимум один основной счёт, но не минимум один. Для наличия основного счёта после создания и смены необходима транзакционная проверка.

Идентификатор сессии хранится в БД в виде криптографического хеша; учебный шестизначный код должен храниться как HMAC с секретом вне БД, поскольку обычный хеш такого короткого кода можно перебрать. Восстановление по отображаемому коду небезопасно для настоящих данных и предназначено только для учебного проекта.

## Учебные SQL-запросы

Все значения из приложения передаются параметрами, а не через конкатенацию строк. В `psql` примеры с `$1` выполняются через подготовленные запросы или приложение.

```sql
-- INNER JOIN: счета выбранного пользователя.
SELECT u.username, a.account_number, a.balance_minor
FROM users AS u
INNER JOIN accounts AS a ON a.user_id = u.id
WHERE u.id = $1;

-- LEFT JOIN и агрегаты: пользователь показывается и без счетов.
SELECT u.id, u.username, COUNT(a.id) AS account_count,
       COALESCE(SUM(a.balance_minor), 0) AS total_minor,
       AVG(a.balance_minor) AS average_minor
FROM users AS u
LEFT JOIN accounts AS a ON a.user_id = u.id
WHERE u.id = $1
GROUP BY u.id, u.username;
```

`CREATE TABLE`, ключи, индексы и проверки находятся в `app/server/migrations/001_core.sql`. Перед демонстрацией нужно применить миграцию к PostgreSQL и проверить примеры на вымышленных данных.
