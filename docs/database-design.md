# Модель данных ZUma Bank

В PostgreSQL 17 банк использует 20 предметных таблиц. В схеме `public` их 16, в `admin_module` три, в `developer_private` одна. Служебную таблицу `schema_migrations` ведёт [механизм миграций](../app/server/migrate.mjs). Она хранит версии и контрольные суммы SQL-файлов и в предметную модель не входит.

ER-диаграмма разделена на шесть частей. Для защиты удобно начать с [операций и проводок](#операции-и-проводки), затем показать [сверку остатка](#сверка-остатка). Определения полей и ограничений доступны в [миграциях PostgreSQL](../app/server/migrations/).

**Как читать диаграммы.** Таблицы без префикса находятся в `public`. У каждой таблицы поля перечислены один раз. Если в другой части повторяется её название, оно обозначает ту же таблицу. `PK` обозначает первичный ключ, `FK` — внешний, `UK` — отдельное ограничение уникальности на столбец. Составные и условные ограничения описаны под схемами. Линии показывают внешние ключи. Сплошная линия означает, что родительский ключ входит в первичный ключ дочерней таблицы. Пунктирная обозначает остальные связи.

## Пользователи и доступ

```mermaid
erDiagram
  users ||..o{ sessions : user_id
  users |o..o{ auth_challenges : user_id

  users {
    uuid id PK
    varchar first_name
    varchar last_name
    varchar username
    varchar phone UK
    text password_hash
    text role
    boolean blocked
    timestamptz created_at
    timestamptz deleted_at
  }
  sessions {
    char token_hash PK
    uuid user_id FK
    timestamptz created_at
    timestamptz expires_at
  }
  auth_challenges {
    uuid id PK
    text purpose
    char code_hash
    varchar first_name
    varchar last_name
    varchar username
    varchar phone
    text pending_password_hash
    uuid user_id FK
    integer attempts
    timestamptz expires_at
    timestamptz used_at
    timestamptz created_at
  }
  auth_rate_limits {
    char bucket_hash PK
    integer attempts
    timestamptz expires_at
  }
```

Уникальный индекс на `lower(username)` исключает логины, отличающиеся только регистром. У действующего пользователя есть телефон и одна роль. При удалении профиля сервер блокирует вход, освобождает номер и сохраняет строку с `deleted_at`, чтобы проводки и журналы сохранили связи.

При регистрации пользователь ещё не создан, поэтому `auth_challenges.user_id` допускает `NULL`. В таблице хранятся хеши учебных кодов и паролей. Хеш токена сессии служит ключом `sessions`. Лимит попыток действует до входа, поэтому `auth_rate_limits` использует хеш адреса и маршрута с серверным секретом без привязки к клиенту.

## Счета и первое начисление

```mermaid
erDiagram
  users ||..o{ accounts : user_id
  users ||--o{ account_opening_keys : user_id
  users ||..o| initial_account_grants : user_id
  accounts ||..o{ account_opening_keys : "account_id, user_id"
  accounts ||..o| initial_account_grants : "account_id, user_id"

  accounts {
    uuid id PK
    uuid user_id FK
    varchar account_number UK
    char currency
    bigint balance_minor
    boolean is_primary
    text status
    timestamptz created_at
  }
  account_opening_keys {
    uuid user_id PK, FK
    uuid key PK
    uuid account_id FK
    jsonb result
    timestamptz created_at
  }
  initial_account_grants {
    uuid id PK
    uuid user_id FK, UK
    uuid account_id FK, UK
    bigint amount_minor
    timestamptz created_at
  }
```

- У клиента может быть несколько счетов. Частичный уникальный индекс по `user_id` при `is_primary` допускает максимум один основной счёт. Закрытый счёт основным быть не может.
- Составные внешние ключи `(account_id, user_id)` ссылаются на уникальную пару `accounts(id, user_id)`. Они проверяют, что клиенту принадлежит именно тот счёт, для которого записано открытие или начисление.
- При открытии счёта [сервер](../app/server/account-service.mjs) блокирует строку владельца. Уникальность `initial_account_grants.user_id` защищает от повторной выдачи 100 000 000 тиынов (1 000 000 ₸). Повтор запроса с прежней парой `(user_id, key)` получает сохранённый результат открытия.
- Первое начисление и соответствующая операция `opening_credit` используют общий UUID. Это правило приложения, отдельного внешнего ключа между ними нет.

## Операции и проводки

```mermaid
erDiagram
  users |o..o{ bank_operations : actor_id
  accounts |o..o{ bank_operations : source_account_id
  accounts |o..o{ bank_operations : target_account_id
  accounts ||..o{ account_ledger : account_id
  bank_operations ||..o{ account_ledger : operation_id

  bank_operations {
    uuid id PK
    text kind
    text status
    uuid actor_id FK
    uuid source_account_id FK
    uuid target_account_id FK
    text target_type
    bigint amount_minor
    bigint fee_minor
    text idempotency_scope
    uuid idempotency_key
    char request_fingerprint
    jsonb response
    timestamptz created_at
    text sender_display_name
    text recipient_display_name
    varchar source_account_last4
    varchar target_account_last4
  }
  account_ledger {
    uuid id PK
    uuid operation_id FK
    uuid account_id FK
    text direction
    bigint amount_minor
    bigint fee_minor
    bigint balance_after_minor
    timestamptz created_at
  }
```

В `bank_operations` хранится одно событие, в `account_ledger` — изменение каждого затронутого счёта. Для перевода сервер создаёт две проводки, для стартового начисления и ручной корректировки — одну. Число проводок определяет [сервис операций](../app/server/transfer-service.mjs). Триггер запрещает менять и удалять записанные проводки.

Например, при переводе **123 456,78 ₸** другому клиенту комиссия составляет **150 ₸**. В таблице все суммы хранятся в целых тиынах.

| Счёт | Направление | `amount_minor` | `fee_minor` | Изменение остатка |
|---|---|---:|---:|---:|
| Отправитель | `debit` | 12 345 678 | 15 000 | −12 360 678 |
| Получатель | `credit` | 12 345 678 | 0 | +12 345 678 |

Перевод, обновление обоих остатков и запись проводок входят в одну транзакцию. Комиссия отражается в проводке отправителя. Отдельного счёта доходов банка в модели нет. Повторный запрос определяется уникальной парой `(idempotency_scope, idempotency_key)`. Сервер проверяет отпечаток запроса, чтобы прежний ключ нельзя было использовать для другой суммы.

## Уведомления

```mermaid
erDiagram
  users ||--o| notification_positions : user_id
  users ||--o| notification_read_state : user_id
  users ||--o{ transfer_notifications : user_id
  account_ledger ||..o| transfer_notifications : id
  bank_operations ||..o{ transfer_notifications : operation_id

  notification_positions {
    uuid user_id PK, FK
    bigint position
  }
  transfer_notifications {
    uuid user_id PK, FK
    bigint position PK
    uuid id FK, UK
    uuid operation_id FK
    timestamptz created_at
  }
  notification_read_state {
    uuid user_id PK, FK
    bigint read_through
  }
```

Для входящего перевода по телефону [триггер](../app/server/migrations/005_transfer_notifications.sql) увеличивает счётчик получателя и записывает событие в рамках денежной транзакции. Пара `(user_id, position)` задаёт порядок уведомлений конкретного клиента. Уникальный `id` совпадает с идентификатором проводки зачисления. `read_through` хранит последнюю прочитанную позицию, поэтому отметка о прочтении сохраняется между входами.

## Личный кабинет и учебные продукты

```mermaid
erDiagram
  users ||..o{ saved_recipients : user_id
  users ||..o{ client_goals : user_id
  users ||--o| user_avatars : user_id
  users ||..o{ learning_product_applications : user_id

  saved_recipients {
    uuid id PK
    uuid user_id FK
    varchar label
    varchar phone
    timestamptz created_at
    timestamptz updated_at
  }
  client_goals {
    uuid id PK
    uuid user_id FK
    varchar title
    boolean completed
    timestamptz created_at
  }
  user_avatars {
    uuid user_id PK, FK
    bytea image
  }
  learning_product_applications {
    uuid id PK
    uuid user_id FK
    uuid idempotency_key
    timestamptz created_at
    date start_date
    jsonb terms
    jsonb rate
  }
```

`saved_recipients.user_id` указывает на владельца адресной книги. Уникальность `(user_id, phone)` действует только внутри неё. Получатель определяется по телефону во время перевода. Если получатель сменит основной счёт, следующий перевод поступит на новый счёт.

Заявка на учебный кредит, ипотеку или вклад хранит условия и ставку на момент расчёта. [Сервис продуктов](../app/server/routes/products.mjs) заново вычисляет график из этого снимка. Обновление каталога не меняет ставку сохранённой заявки. Уникальность `(user_id, idempotency_key)` исключает повторную запись заявки. Расчёты не создают проводок.

## Администрирование и журналы

```mermaid
erDiagram
  users ||..o{ "admin_module.audit" : actor_id
  users ||--o{ "admin_module.idempotency" : actor_id
  users ||..o{ "developer_private.audit" : actor_id

  "admin_module.requests" {
    uuid id PK
    jsonb data
  }
  "admin_module.audit" {
    uuid id PK
    uuid actor_id FK
    text action
    uuid target_id
    timestamptz created_at
  }
  "admin_module.idempotency" {
    uuid actor_id PK, FK
    text scope PK
    uuid key PK
    jsonb input
    jsonb result
  }
  "developer_private.audit" {
    uuid id PK
    uuid actor_id FK
    jsonb action
    uuid operation_id UK
    timestamptz created_at
  }
```

`admin_module.requests.data` содержит инициатора, действие, срок, статус и решения согласующих. [Сервис](../app/server/admin/service.mjs) блокирует строку заявки и проверяет роли участников перед исполнением. В `admin_module.audit.target_id` он записывает UUID заявки. Связи внутри JSON и ссылка `target_id` контролируются приложением, поэтому на схеме у них нет пометки `FK`.

Действия Суперадмина попадают в `developer_private.audit`. Их `operation_id` уникален, но техническое действие не всегда связано с денежной операцией. [Роль приложения](../app/server/admin/grant-runtime.sql) может добавлять записи в этот журнал. Читать доступную часть журнала она может только через `admin_module.list_developer_audit`, которая повторно проверяет полномочия Суперадмина.

## Нормализация и снимки данных

1. **Первая нормальная форма.** Номер счёта, сумма, телефон и статус занимают отдельные поля. Счета, сессии и проводки представлены отдельными строками. Составные документы JSONB разбираются на уровне сервиса.
2. **Вторая нормальная форма.** В `account_opening_keys` сохранённый результат относится к паре `(user_id, key)`. По одному идентификатору клиента нельзя выбрать конкретную попытку открытия, а ключ могут независимо использовать разные клиенты.
3. **Третья нормальная форма.** Актуальное имя владельца хранится в `users`. Для показа владельца счёта сервер использует `accounts.user_id`. В таблице счетов нет дополнительной зависимости «владелец → имя».
4. **Границы нормализации.** Имена сторон и последние цифры реквизитов в чеке фиксируются в момент операции. Сохранённые ответы для повторных запросов и ставки продуктов тоже относятся к конкретному моменту. Список решений в JSONB не имеет отдельных внешних ключей для каждого голоса. Разбор 3НФ для реляционной части не распространяется автоматически на вложенные документы.

## Сверка остатка

`accounts.balance_minor` позволяет получить текущий остаток без суммирования всей истории. `account_ledger.balance_after_minor` фиксирует остаток после конкретной проводки. Для проверки можно независимо восстановить баланс из зачислений, списаний и комиссий.

Запрос принимает UUID владельца через параметр `$1`. `INNER JOIN` выбирает его счета, а `LEFT JOIN` сохраняет счёт без проводок. Для счёта с полной историей ожидаемое значение `difference_minor` равно нулю.

```sql
WITH balances AS (
  SELECT a.id, a.balance_minor,
         COALESCE(SUM(CASE l.direction
           WHEN 'credit' THEN l.amount_minor
           WHEN 'debit' THEN -(l.amount_minor + l.fee_minor)
         END), 0) AS ledger_minor
  FROM users AS u
  INNER JOIN accounts AS a ON a.user_id = u.id
  LEFT JOIN account_ledger AS l ON l.account_id = a.id
  WHERE u.id = $1
  GROUP BY a.id, a.balance_minor
)
SELECT id, balance_minor, ledger_minor,
       balance_minor - ledger_minor AS difference_minor
FROM balances
ORDER BY id;
```

[Учебные SQL-примеры](syllabus-sql.sql) показывают также связи многие-ко-многим и агрегаты по клиентам. [Тест схемы](../app/tests/database-design.test.mjs) сверяет состав таблиц с миграциями. С `TEST_DATABASE_URL` он дополнительно сопоставляет поля, первичные и внешние ключи с каталогом тестовой PostgreSQL. [Порядок запуска проверок](verification.md).
