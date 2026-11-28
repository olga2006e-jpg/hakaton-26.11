# Payment integration status — Round 7

Inspected: `origin/backend` = `303de1d2ae65727541eb08170e6e575c009abc35` (same as Rounds 5–6), plus `origin/main`, `origin/desing`, `origin/integration`.
Search for `createInvoiceLink`, `pre_checkout`, `successful_payment`, `/orders`, `/hall`, `invoice` in `backend/` on all four branches.

**Result: nothing from the payment contract exists.** The only hit is the `DEV_MODE`-only demo stub `POST /api/orders` (returns `{"demo": true}`; 404 in production).
Therefore «Покупка билетов пока недоступна» is the correct behaviour: purchasing is OFF by default (`VITE_PURCHASING_ENABLED`), and with it ON the app asks the backend, gets 404 and shows «Схема зала недоступна» / «Покупка билетов пока недоступна». Nothing is simulated.

## Missing backend pieces (exact list)
| # | Piece | Needed for |
|---|---|---|
| 1 | `GET /api/performances/{id}/hall` | hall geometry per performance |
| 2 | `GET /api/performances/{id}/seats` | server-authoritative availability + prices (`price_minor`), isolated **test inventory** |
| 3 | `POST /api/performances/{id}/orders` (idempotency key, optional `promo_code`) | reservation with expiry, server total, `test_mode` flag |
| 4 | `GET /api/orders/{id}`, `POST /api/orders/{id}/cancel` | server-confirmed status, release of held seats |
| 5 | Bot API `createInvoiceLink` (provider token from the **environment**, never in source/frontend) | `invoice_url` returned with the order |
| 6 | aiogram `pre_checkout_query` handler | re-validate order, seats, amount, expiry before the user pays |
| 7 | aiogram `successful_payment` handler | idempotent confirmation (unique `telegram_payment_charge_id`), ticket issuance |
| 8 | Reservation expiry job | release seats of unpaid orders |
| 9 | Test/live separation | test provider token ↔ `test_mode:true` orders/tickets, live disabled |
| 10 | DB tables: seats/inventory, orders, order_items, payments, tickets | persistence |

Contracts: `docs/BACKEND_PAYMENT_CONTRACT.md`, `docs/BACKEND_CONTRACT_ADDENDUM_R5.md`, `docs/TEST_PAYMENTS_RUNBOOK.md`.

## Decision needed before I implement it
You asked me to report the gaps *before* an independent backend implementation, and to coordinate ownership first. This is a large change to shared, security-sensitive code (money, inventory, bot handlers) and I have not touched it. I can build it on a separate local branch (like the media-upload proposal) with tests that use a fake Telegram client, but a real test payment can only be verified with your BotFather provider token in the environment and a real Telegram client. Please confirm (a) the backend owner agrees, and (b) that I should proceed on a proposal branch.

## Frontend readiness (verified with mocked endpoints only)
Mode guard (`test_mode` ↔ `VITE_PAYMENT_TEST_MODE`), static-inventory guard, total/currency check, invoice URL allow-list (`https://t.me/$…`), idempotent retries, success only on server-confirmed status: unchanged and covered by Round 6 tests. These prove frontend handling, **not** a completed test payment.
