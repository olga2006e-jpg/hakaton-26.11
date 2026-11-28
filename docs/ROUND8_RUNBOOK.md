# Round 8 — checkout, tickets, publications: runbook

## What runs where
| Piece | Entry point | Notes |
|---|---|---|
| Regular API (catalogue, admin, uploads, promos, publications, credits, sales modes) | `app.main:app` | no payments |
| Payments (PayMaster **TEST**) + regular API | `app.paymaster_sandbox:app` | long-polls Bot API for `pre_checkout_query` / `successful_payment`; refuses to start without a `…:TEST:…` token, with `DEV_MODE=true`, with a webhook set, or for a bot other than `pokrovka_test_bot` (override: `PAYMASTER_TEST_BOT_USERNAME`) |
| Frontend | `npm run dev` / `npm run build` | |

Run **one** consumer of bot updates only (never two pollers, never a webhook at the same time).

## Required environment (backend, never committed)
`BOT_TOKEN`, `BOT_USERNAME`, `MINI_APP_SHORT_NAME`, `ADMIN_IDS`, `FRONTEND_URL`, `DB_PATH`, `DEV_MODE=false`, `SEED_DEMO=false` — as before.
Payments: `PAYMASTER_TEST_TOKEN` (provider token from BotFather, test).
Tickets and contacts: `SUPPORT_PHONE`, `SUPPORT_EMAIL`, `VENUE_ADDRESS`, `PRIVACY_URL`, `TERMS_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_SECURITY` (`starttls`|`ssl`).
Publications: `TELEGRAM_CHANNEL_ID` (`@channel` or `-100…`; the bot must be a channel admin), optional `PUBLICATION_DRY_RUN=true`.
Uploads: `MEDIA_DIR` on a persistent volume, optional `MAX_IMAGE_BYTES`, `MAX_VIDEO_BYTES`.
Frontend: `VITE_PURCHASING_ENABLED=true`, `VITE_PAYMENT_TEST_MODE=true` (must match the backend's test mode), `VITE_PROMO_ENABLED=true`, `VITE_BOT_USERNAME`, `VITE_APP_SHORT_NAME`.

## Startup (local)
```bash
cd backend && pip install -r requirements.txt            # adds segno (QR codes)
export $(grep -v '^#' .env | xargs)                      # your local, uncommitted .env
uvicorn app.paymaster_sandbox:app --port 8000            # payments + API   (or app.main:app without payments)
cd ../frontend && npm install && npm run dev
```

## Data collected at checkout
Telegram's native payment form collects name, e-mail and phone (`need_name`, `need_email`, `need_phone_number`; no shipping address). The app never asks again. The server validates them in `pre_checkout_query` (a bad value is shown to the buyer in the payment sheet), stores them in `pm_test_orders` (SQLite file — protect and back it up like any personal-data store), returns the buyer's own e-mail only to the owner of the order, never logs them, and does not put them in public API responses. Retention/deletion policy is not implemented — needs a decision by the theatre.

## Ticket delivery
On `successful_payment` the server issues tickets exactly once (`PTT-…` ids + QR `DEMO:<id>`), then sends the e-mail (SMTP) and a bot message. Statuses (`delivery.email`): `pending` → `sent` | `failed` (retried at 1 min, 5 min, 30 min, 2 h, 6 h; then `gave_up`) | `not_configured` | `no_email`. The UI says «отправлены» only for `sent`. Admins can re-run delivery: `POST /api/admin/orders/{id}/resend-email`.
Test tickets are marked «Демонстрационная покупка: билет недействителен для входа», the QR prefix is `DEMO:`, and there is no validation endpoint.

## Publications
Admin → Публикации: pick show (and optionally a session) → generate draft → edit → attach a photo/video from the device → preview with the «Купить билет» button → copy or publish. Links are built by the server: `https://t.me/<bot>/<app>?startapp=show_<id>` or `…=book_<show>_<performance>`. Duplicate protection: same idempotency key → same result; identical content within 24 h → 409.

## Not verified here (needs your environment)
A real PayMaster test payment, real Telegram delivery of the bot message and channel post, a real SMTP provider, a real iPhone.
