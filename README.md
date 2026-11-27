# Театр на Покровке — Telegram Mini App

Витрина спектаклей + админка. Покупка — через внешнюю билетную систему (openLink).

## Запуск локально

### Backend (терминал 1)
cd backend
python -m venv venv && source venv/bin/activate   # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                               # заполнить BOT_TOKEN, ADMIN_IDS
uvicorn app.main:app --reload                      # http://localhost:8000/docs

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
- Витрина:  https://t.me/BOT_USERNAME/app
- Спектакль: https://t.me/BOT_USERNAME/app?startapp=show_1
- Админка:  https://t.me/BOT_USERNAME/app?startapp=admin

## Важно
- SQLite качать не нужно — файл data/theatre.db создаётся сам.
- DEV_MODE=true — вход в админку в браузере без Telegram (по VITE_DEV_TELEGRAM_ID).
- В проде DEV_MODE=false, BOT_TOKEN только на сервере.