# Театр на Покровке — Telegram Mini App

Витрина спектаклей + админка. Покупка — через внешнюю билетную систему (openLink).

## Запуск локально

### Backend (терминал 1)
cd backend
python -m venv venv && source venv/bin/activate   # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                               # заполнить BOT_TOKEN, ADMIN_IDS
uvicorn app.main:app --reload                      # http://localhost:8000/docs
# для локальной разработки с демо-афишей: в backend/.env DEV_MODE=true, SEED_DEMO=true

### Тесты backend (временная SQLite, рабочая база не затрагивается)
cd backend && pip install -r requirements-dev.txt && python -m pytest -q

### Бот (терминал 2, опционально)
cd backend && python bot.py

### Frontend (терминал 3)
cd frontend
npm install
cp .env.example .env
npm run dev                                        # http://localhost:5173
# без backend: в frontend/.env поставить VITE_USE_MOCKS=true
# подробности (дизайн, бот, деплой): frontend/README.md

## Ссылки
`APP` — короткое имя Mini App (MINI_APP_SHORT_NAME = VITE_APP_SHORT_NAME).
- Витрина:  https://t.me/BOT_USERNAME/APP
- Спектакль: https://t.me/BOT_USERNAME/APP?startapp=show_1
- Админка:  https://t.me/BOT_USERNAME/APP?startapp=admin

## Переменные окружения backend (backend/.env)
| Переменная | По умолчанию | Назначение |
|---|---|---|
| BOT_TOKEN | — | Токен бота от @BotFather. Только на сервере, не коммитить. |
| BOT_USERNAME | — | Имя бота без @ (для ссылок в bot.py). |
| MINI_APP_SHORT_NAME | app | Короткое имя Mini App из BotFather; должно совпадать с VITE_APP_SHORT_NAME. |
| ADMIN_IDS | — | Telegram ID админов через запятую (узнать: /whoami в боте). |
| FRONTEND_URL | http://localhost:5173 | Адрес фронтенда для CORS. |
| DEV_MODE | false | Только локально: вход по X-Dev-Telegram-Id (если initData нет) и демо-эндпоинты бронирования. |
| SEED_DEMO | false | Заполнить пустую базу демо-спектаклями. Существующие данные не трогаются. |
| DB_PATH | data/theatre.db | Путь к SQLite-базе. |

## Важно
- SQLite качать не нужно — файл создаётся сам (пустым, если SEED_DEMO=false).
- Если передан initData, проверяется только он: невалидная подпись или auth_date старше 24 ч → 401, даже при DEV_MODE=true.
- В проде DEV_MODE=false: /api/orders и /api/performances/{id}/select-seats отвечают 404, схема зала в API не отдаётся.
- ticket_url: только http(s):// с хостом. Пустая ссылка допустима, но такой сеанс не считается доступным к покупке (не влияет на next_date/price_from).
- next_date и price_from в /api/shows считаются только по будущим сеансам on_sale с действительной ссылкой.

## Интеграция frontend ↔ backend
Состояние интеграции, переменные окружения и блокеры нативной оплаты: [docs/INTEGRATION_FRONTEND_BACKEND.md](docs/INTEGRATION_FRONTEND_BACKEND.md).
