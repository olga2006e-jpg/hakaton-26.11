# Real Telegram **test** payments — what is needed and what is not done

Status: **blocked on the backend.** The frontend is ready (MainButton → `createOrder` → `openInvoice` → server-verified confirmation, guards below). The backend endpoints from `BACKEND_PAYMENT_CONTRACT.md` do not exist yet, so a test payment sheet **cannot be opened from this repository today**. We did not build an imitation payment screen and did not fake any success.

> Source caveat: Telegram documentation (`core.telegram.org/bots/payments`, `/bots/webapps`, `/bots/api#createinvoicelink`) could not be fetched in the build environment. The steps below follow prior knowledge of it; verify against the current docs.

## What the team must set up (outside this repo)
1. **A separate test bot** (not the production bot) and its own Mini App registration pointing to the **test** frontend URL (HTTPS).
2. **A test payment provider in BotFather**: `/mybots` → the test bot → *Payments* → choose a provider that offers a **test-mode token**. The resulting *test* provider token is stored **only in the test backend's server environment** — never in a `VITE_*` variable, never in the repo, never in chat.
3. **An isolated test backend** (separate deployment, separate SQLite file, separate bot token) implementing the contract:
   - `POST /api/performances/{id}/orders` → validates the user (initData), seats, availability, prices, currency, total → holds seats → calls Bot API `createInvoiceLink` (title, description, payload = opaque order id, `provider_token` = **test** token, `currency`, `prices` in minor units) → returns `invoice_url` + `total_minor` + `currency` + `test_mode: true`.
   - bot handler for `pre_checkout_query` (validate order, owner, amount, currency, hold) and idempotent `successful_payment` (mark paid → commit/issue test tickets → `confirmed`).
   - `GET /api/orders/{id}` returning `confirmed` only after the bot processed `successful_payment`.
   - Inventory for the test run may be static **only inside this isolated test backend**; it must never be reachable from the production frontend.
4. **Frontend test build**: `VITE_PURCHASING_ENABLED=true`, `VITE_PAYMENT_TEST_MODE=true`, `VITE_API_URL=<test backend>`; no token variables exist or are needed.
5. **Real-device pass** (iOS/Android Telegram) with the test provider's test card.

## Safeguards already implemented in the frontend
| Guard | Behaviour |
|---|---|
| Purchasing off by default | needs `VITE_PURCHASING_ENABLED=true` |
| Test ↔ live mismatch | `order.test_mode` must equal `VITE_PAYMENT_TEST_MODE`, otherwise no invoice, order cancelled |
| Static data | an inventory marked `source: "fixture"` cannot create orders unless in test mode; fixture only exists in `vite dev` |
| Invoice URL | only `https://t.me/$…` / `https://t.me/invoice/…` from the backend reaches `openInvoice`; ordinary URLs never do |
| Totals | client sends only `seat_ids` + `idempotency_key`; backend currency/total must equal what the customer saw |
| Success | only `status: "confirmed"` from `GET /api/orders/{id}`; Telegram's `paid` is a hint |
| Duplicates | in-flight lock + MainButton progress/inactive state + idempotency key |
| Secrets | no provider/bot tokens or `VITE_*TOKEN/SECRET` anywhere in source or build (checked by test SEC) |

## Real-device checklist (to run once the test backend exists) — NOT done
- MainButton shows «Купить за …» only with seats selected; shows progress while the order is created; hidden after success.
- `openInvoice` shows Telegram's native sheet with the correct total; cancel → «Оплата отменена»; declined card → «Платёж не прошёл»; success → «Подтверждаем оплату…» → tickets only after server `confirmed`.
- Killing the app during payment, then reopening: order status is the source of truth.
- Viewport: seat map fully visible, no page scroll, with and without the MainButton; iPhone with notch/home indicator.
