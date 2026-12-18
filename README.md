# ZUma Bank

Учебный веб-банк для Казахстана. В кабинете можно открыть счёт в тенге, перевести учебные деньги и посмотреть историю операций. Интерфейс доступен на русском, казахском и английском. Светлая и тёмная темы используют один пейзаж с дюнами, восходом и закатом солнца и луны.

[Открыть сайт](https://zuma-bank.onrender.com/) · [Регистрация](https://zuma-bank.onrender.com/register) · [Команда банка](https://zuma-bank.onrender.com/team) · [Документация проекта](https://github.com/Distales/ZUma_Bank/tree/release/full-project/docs)

Используйте вымышленные данные и отдельный пароль. Коды регистрации и восстановления видны на экране всем, кто введёт номер. SMS не отправляется. Балансы и переводы учебные.

[ER-диаграмма и сверка балансов](https://github.com/Distales/ZUma_Bank/blob/release/full-project/docs/database-design.md) · [Как проверить проект](https://github.com/Distales/ZUma_Bank/blob/release/full-project/docs/verification.md)

## Возможности

| Раздел | Как работает |
|---|---|
| Регистрация и вход | Логин или номер телефона и пароль. При регистрации и восстановлении сервер проверяет Turnstile. |
| Счета | Клиент сам открывает счета с автоматически назначаемыми реквизитами. На первый зачисляется 1 000 000 ₸, остальные открываются с нулевым балансом. Основной счёт можно сменить. |
| Переводы | Между своими счетами и по телефону другому клиенту. Сервер рассчитывает комиссию, ведёт историю и защищает от повторного списания. |
| Сервис | Адресная книга, уведомления о переводах и курсы Национального Банка Казахстана. |
| Управление | Заявки на блокировку и ручную корректировку баланса требуют двух одобрений. Удаление пользователей, закрытие счетов и смена ролей доступны Суперадмину. |
| Профиль | Загрузка и замена аватарки, личный список целей. |
| Продукты | Учебные кредиты, ипотека и депозиты. Расчёты и графики сохраняются в кабинете. |
| Учебные страницы | HTML5, цели и валидация на чистом JavaScript, учебный сценарий JWT и Bootstrap, выписка на EJS. |

**Комиссии по телефону.** До 100 000 ₸ включительно комиссия нулевая. Свыше 100 000 ₸ до 500 000 ₸ включительно — 150 ₸. Для суммы свыше 500 000 ₸ — 0,2%. Комиссия списывается сверх суммы. Между своими счетами комиссии нет.

## Локальный запуск

Нужны Git и Docker с Compose. Команды выполняются в корне репозитория.

```powershell
git clone https://github.com/Distales/ZUma_Bank.git
cd ZUma_Bank
Copy-Item .env.example .env
```

В `.env` укажите URL-безопасный пароль локального PostgreSQL, случайный секрет для учебных кодов и пару ключей Turnstile. Для тестовых ключей в этой конфигурации задайте `TURNSTILE_HOSTNAME=example.com`, поскольку тестовый Siteverify возвращает этот hostname. [.env.example](.env.example) · [Тестовые ключи Cloudflare](https://developers.cloudflare.com/turnstile/troubleshooting/testing/)

```powershell
docker compose up --build -d
docker compose logs -f server
```

Приложение доступно по [localhost:3000](http://localhost:3000). При старте сервер применяет миграции. Для остановки выполните `docker compose down`. Данные локальной БД сохраняются в томе Docker.

Для работы с интерфейсом запустите Vite с Node.js 24 и npm. Оставьте сервер Compose запущенным.

```powershell
cd app
npm ci
npm run dev
```

Vite открывает `http://localhost:5173` и проксирует API на порт 3000. Для формы регистрации в Vite задайте публичный ключ в `VITE_TURNSTILE_SITE_KEY`.

## Структура

| Путь | Назначение |
|---|---|
| [app/src](app/src) | Vue 3, маршруты, экраны, темы и локализация |
| [app/public](app/public) | Статические учебные страницы, изображения, шрифты, иконка и карта сайта |
| [app/server](app/server) | Express, бизнес-операции, сессии, роли, EJS и миграции PostgreSQL |
| [docs/openapi.json](docs/openapi.json) | OpenAPI и схемы входящих запросов для серверной валидации |
| [compose.yaml](compose.yaml), [Dockerfile](Dockerfile), [render.yaml](render.yaml) | Локальный запуск, сборка и публикация |

## GitHub и размещение

- [`main`](https://github.com/Distales/ZUma_Bank/tree/main) содержит всё для сборки и запуска сайта. Render Free размещает клиент и API вместе, хранение данных обеспечивает Neon Free. После простоя у первого запроса возможна задержка. [Состояние сайта](https://zuma-bank.onrender.com/healthz).
- [`release/full-project`](https://github.com/Distales/ZUma_Bank/tree/release/full-project) содержит код, тесты, Obsidian, материалы по силлабусу и историю решений. [Как запустить тесты](https://github.com/Distales/ZUma_Bank/blob/release/full-project/docs/verification.md) · [Вклад команды и текущий статус](https://github.com/Distales/ZUma_Bank/blob/release/full-project/docs/project-status.md).
- В Render `DATABASE_URL` указывает на ограниченную роль `zuma_runtime`, а `MIGRATION_DATABASE_URL` — на владельца схемы. Ключи и строки подключения задаются в окружении Render. [Правила выпуска](https://github.com/Distales/ZUma_Bank/blob/release/full-project/docs/admin-integration.md#выпуск-на-render-free).
