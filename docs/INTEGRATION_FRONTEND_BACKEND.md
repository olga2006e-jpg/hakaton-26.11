# Интеграция frontend ↔ backend

Источники: ветка `backend` @ `303de1d2ae65727541eb08170e6e575c009abc35` и ветка `frontend` @ `f63c42c5dcf9584f4d791b3ca68f8fc8194ae6d5`
(общий предок `6b79c02b11d6846a06ceb58c86aea456d3022c4b`). Итог — в ветке `frontend`.

## Что работает вместе (проверено на настоящем backend, одноразовая БД)
Афиша, страница спектакля и выбор сеанса · вход через Telegram `initData` (проверка подписи на сервере) · кабинет администратора (создание/правка спектаклей, сеансы, валидация) · сохранение данных после перезапуска · production-сборка · интерактивная схема зала **только на статичной dev-фикстуре** (см. ниже).

## Чего в backend НЕТ (блокеры покупки)
В backend нет ни одного метода из контракта нативной оплаты, поэтому покупка в приложении **выключена** и честно сообщает об этом:
`GET /api/performances/{id}/hall` · `GET /api/performances/{id}/seats` · `POST /api/performances/{id}/orders` · `GET /api/orders/{id}` · `POST /api/orders/{id}/cancel` · создание счёта (`createInvoiceLink`) · обработчики бота `pre_checkout_query` / `successful_payment` · выдача билетов · `credits` и `test_mode`.
Заглушки `/api/orders` и `select-seats` (только `DEV_MODE=true`, ответ `{"demo": true}`) — не покупка, фронтенд их не вызывает.
Контракт и план тестовых платежей: `docs/BACKEND_PAYMENT_CONTRACT.md`, `docs/BACKEND_CONTRACT_ADDENDUM_R5.md`, `docs/TEST_PAYMENTS_RUNBOOK.md`.

## Переменные окружения
**backend/.env** (не коммитить): `BOT_TOKEN`, `BOT_USERNAME`, `MINI_APP_SHORT_NAME`, `ADMIN_IDS`, `FRONTEND_URL`, `DEV_MODE`, `SEED_DEMO`, `DB_PATH`. В production: `DEV_MODE=false`, `SEED_DEMO=false`.
**frontend/.env** (см. `frontend/.env.example`): `VITE_API_URL`, `VITE_PROXY_TARGET`, `VITE_BOT_USERNAME`, `VITE_APP_SHORT_NAME` (= `MINI_APP_SHORT_NAME`), `VITE_DEV_TELEGRAM_ID` (в production пусто), `VITE_USE_MOCKS`, а также переключатели покупки (все по умолчанию выключены): `VITE_PURCHASING_ENABLED`, `VITE_PAYMENT_TEST_MODE`, `VITE_ORDER_POLL_MS`, `VITE_ORDER_VERIFY_TIMEOUT_MS`, `VITE_DEV_HALL_FIXTURE` (только `npm run dev`).
Токены платёжного провайдера и бота во frontend быть не должны.

| Среда | backend | frontend |
|---|---|---|
| Локальная разработка | `DEV_MODE=true`, `SEED_DEMO=true` (по желанию) | `VITE_DEV_TELEGRAM_ID=<ваш id>` |
| Тест в Telegram (сейчас) | `DEV_MODE=false`, настоящий `BOT_TOKEN`, `ADMIN_IDS` | `VITE_DEV_TELEGRAM_ID` пусто, покупка выключена |
| Тест платежей (после готовности backend) | отдельный тестовый backend/бот/БД, `test_mode: true` в ответах | `VITE_PURCHASING_ENABLED=true`, `VITE_PAYMENT_TEST_MODE=true` |
| Production | `DEV_MODE=false`, `SEED_DEMO=false` | переключатели покупки не заданы, пока backend не подтвердил исполнение заказов |

## Запуск вместе
```bash
cd backend && python -m venv venv && source venv/bin/activate && pip install -r requirements.txt
cp .env.example .env   # заполнить BOT_TOKEN, ADMIN_IDS; для локальной разработки DEV_MODE=true
uvicorn app.main:app --reload
cd ../frontend && npm install && cp .env.example .env && npm run dev
# тесты backend (временная SQLite): cd backend && pip install -r requirements-dev.txt && python -m pytest -q
```

## Решения при слиянии
См. описание коммитов и отчёт об интеграции: backend слит без конфликтов (ветка `frontend` не меняла `backend/`); Раунд 5 наложен покомпонентным трёхсторонним слиянием поверх реальных правок команды (реальные данные театра, тексты ошибок оплаты, защита dev-фикстуры, обёртка `Poster`). Анонимные тестовые данные (`data/theatre.ts`, `api/mocks.ts`, `public/demo-*`) не переносились.
