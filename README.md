[![ZUma Bank — учебный веб-банк Казахстана](.github/cover.svg)](https://zuma-bank.onrender.com/)

<p align="center">
  <strong><a href="https://zuma-bank.onrender.com/">Открыть сайт</a></strong> &nbsp; · &nbsp;
  <a href="https://github.com/Distales/ZUma_Bank/blob/release/full-project/docs/README.md">Документация</a> &nbsp; · &nbsp;
  <a href="https://github.com/Distales/ZUma_Bank/blob/release/full-project/docs/database-design.md">ER-диаграмма</a> &nbsp; · &nbsp;
  <a href="docs/openapi.json">OpenAPI</a> &nbsp; · &nbsp;
  <a href="https://github.com/Distales/ZUma_Bank/blob/release/full-project/docs/verification.md">Тестирование</a>
</p>

**ZUma Bank** позволяет открыть счёт в тенге, перевести деньги по номеру телефона и проверить результат по чеку, истории и уведомлению получателя. Интерфейс доступен на русском, казахском и английском языках. При смене темы над дюнами восходит солнце или луна.

> [!IMPORTANT]
> Все деньги учебные. Используйте вымышленный номер и отдельный пароль. Код регистрации и восстановления виден на экране любому, кто введёт номер. SMS не отправляются.

## Первый перевод

1. [Зарегистрируйтесь](https://zuma-bank.onrender.com/register) и откройте первый счёт. На него поступит **1 000 000 ₸**. Каждый следующий счёт открывается с нулевым остатком.
2. Для перевода по телефону зарегистрируйте второго клиента в другом браузере и откройте ему счёт. Добавьте его номер телефона в «Получатели» первого клиента.
3. Выберите получателя и отправьте **120 000 ₸**. Комиссия составит **150 ₸**. После перевода на первом счёте отправителя останется **879 850 ₸**, а получателю поступит вся сумма перевода.
4. У отправителя откройте операцию в истории и проверьте чек. У получателя откройте уведомление и проверьте, что отметка о новом сообщении исчезла.

<details>
<summary><strong>Как рассчитывается комиссия</strong></summary>

| Куда отправляем | Сумма перевода | Комиссия |
|---|---:|---:|
| Между своими счетами | Любая | 0 ₸ |
| По телефону | До 100 000 ₸ включительно | 0 ₸ |
| По телефону | Свыше 100 000 до 500 000 ₸ включительно | 150 ₸ |
| По телефону | Свыше 500 000 ₸ | 0,2% от всей суммы |

Сервер списывает комиссию сверх суммы. [Расчёт и защита от повторного списания](app/server/transfer-service.mjs) используют целые суммы в тиынах.

</details>

## Как устроен проект

В `main` находится версия для публикации. [`release/full-project`](https://github.com/Distales/ZUma_Bank/tree/release/full-project) содержит тот же код, тесты, учебные примеры и заметки Obsidian.

| Что посмотреть | Где искать |
|---|---|
| Кабинет, сохранённые получатели, аватары и цели | [Экраны Vue](app/src/views) и [переводы интерфейса](app/src/i18n) |
| Кредиты, ипотека и депозиты | [Расчёты и графики](app/src/views/ProductsView.vue), [серверные маршруты](app/server/routes/products.mjs) |
| Сессии, роли и согласование заявок двумя администраторами | [Express](app/server/app.mjs), [администрирование](app/server/admin), [проверка прав](https://github.com/Distales/ZUma_Bank/blob/release/full-project/docs/security.md) |
| Как устроены переводы и проводки | [Контракт API](https://github.com/Distales/ZUma_Bank/blob/release/full-project/docs/api.md), [схема PostgreSQL](https://github.com/Distales/ZUma_Bank/blob/release/full-project/docs/database-design.md) и [миграции](app/server/migrations) |
| Подготовка к защите | [Вклад четырёх участников](https://github.com/Distales/ZUma_Bank/blob/release/full-project/docs/project-status.md), [темы силлабуса](https://github.com/Distales/ZUma_Bank/blob/release/full-project/Obsidian/Покрытие%20силлабуса.md) |

## Локальный запуск

Понадобятся Git и Docker с Compose. Команды ниже рассчитаны на PowerShell 7.2 или новее. Для первого запуска нужен интернет.

```powershell
git clone https://github.com/Distales/ZUma_Bank.git
cd ZUma_Bank
if (-not (Test-Path .env)) {
    function New-ZumaLocalSecret {
        [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
    }
    (Get-Content .env.example -Raw).
        Replace('replace-with-local-url-safe-value', (New-ZumaLocalSecret)).
        Replace('replace-with-at-least-32-random-bytes', (New-ZumaLocalSecret)) |
        Set-Content .env -Encoding utf8
}

docker compose up --build -d
```

Откройте [localhost:3000](http://localhost:3000). При первом запуске сервер применяет миграции. Когда [проверка состояния](http://localhost:3000/healthz) вернёт `{"status":"ok"}`, приложение готово. Логи доступны по команде `docker compose logs -f server`. Команда `docker compose down` останавливает контейнеры и сохраняет данные в томе PostgreSQL.

<details>
<summary><strong>Настройка .env и запуск интерфейса через Vite</strong></summary>

Команды выше создают `.env` только при его отсутствии. Если файл уже есть, сверьте `ALLOWED_ORIGINS` с [.env.example](.env.example). В списке нужны `http://localhost:3000` для Docker и `http://localhost:5173` для Vite. После изменений выполните `docker compose up -d`.

Локальный шаблон использует [публичные тестовые ключи Turnstile](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) с `TURNSTILE_HOSTNAME=example.com`. Для публикации нужны собственные ключи и домен. Храните секреты вне Git.

Для разработки интерфейса оставьте сервер Docker запущенным. В отдельном терминале с Node.js 24 выполните из корня проекта следующие команды.

```powershell
cd app
npm ci
$env:VITE_TURNSTILE_SITE_KEY = '1x00000000000000000000AA'
npm run dev -- --strictPort
```

Откройте [localhost:5173](http://localhost:5173). Vite передаёт запросы API серверу на порту 3000. Если используете собственную пару Turnstile, укажите её публичный ключ в `VITE_TURNSTILE_SITE_KEY`.

</details>

## Проверка и публикация

- **Тесты.** В [полной версии](https://github.com/Distales/ZUma_Bank/tree/release/full-project) есть [инструкция](https://github.com/Distales/ZUma_Bank/blob/release/full-project/docs/verification.md) и [тесты](https://github.com/Distales/ZUma_Bank/tree/release/full-project/app/tests) для отдельной PostgreSQL 17. Перед запуском проверьте, что тестовая база изолирована от рабочей.
- **Развёртывание.** [Dockerfile](Dockerfile) собирает Vue и Express в один образ. [Render](render.yaml) запускает его из `main` вручную, данные хранятся в Neon. [Порядок выпуска](https://github.com/Distales/ZUma_Bank/blob/release/full-project/docs/admin-integration.md#выпуск-на-render-free).
- **Доступность.** После простоя первый запрос может занять больше времени. [Проверить сервер](https://zuma-bank.onrender.com/healthz) или [посмотреть курсы НБРК](https://zuma-bank.onrender.com/api/v1/rates).
