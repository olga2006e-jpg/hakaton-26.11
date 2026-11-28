# Proposal: native ticket purchase — API and inventory contract

**Status: PROPOSAL for the backend owner. Nothing here is implemented in the backend; no backend file was modified.**
The previous contract ("no payment processing") is superseded at product level, so this needs the backend team's explicit agreement. Stack unchanged: FastAPI, SQLite (`sqlite3`), Pydantic v2, aiogram, python-dotenv.

> Source caveat: `core.telegram.org` was not reachable from the build environment, so the Telegram details below come from prior knowledge of the public docs (webapps, payments, Bot API `createInvoiceLink`). Re-verify them against the current documentation before implementing.

## 0. Hard preconditions (before ANY real charge)
1. **One source of truth for inventory.** Seats/prices must come from the theatre's authorised ticketing system (or another explicitly approved inventory mechanism) via an authorised integration. **Do not create a second, unsynchronised ticket inventory** in SQLite that can sell a seat the real system already sold.
2. **Fulfilment is proven.** Real charging stays disabled until the backend team confirms that a successfully paid order can actually be fulfilled (seat committed in the source system, ticket issued).
3. **Test mode first**: a separate test bot / test provider token; `VITE_PAYMENT_TEST_MODE=true` shows customers a "no money is charged" notice.
4. Refund/failed-fulfilment path defined (what happens when payment succeeded but the seat can't be committed).

## 1. What the backend must always do itself (never trust the client)
Validate on the server, independently of frontend input: the Telegram user (initData signature + 24 h `auth_date`, as today), that the seats exist for that performance, current availability, authoritative price per seat, **currency**, and the **total**. The client sends only `seat_ids` and an idempotency key; any total/price sent by a client is ignored.

## 2. Endpoints (all require `X-Telegram-Init-Data`; no dev bypass in production)

### 2.1 `GET /api/performances/{perf_id}/hall` → hall geometry (static, per performance)
```json
{ "schema_version": 1,
  "stage":  {"label_ru": "СЦЕНА", "label_position": [274, -18]},
  "exit":   {"label_ru": "Выход", "label_position": [395, 483]},
  "obstacles": [{"polygon": [[x,y], ...]}],
  "sectors": [{
     "id": "zone-01", "label_ru": "Первый ряд (левая)", "kind": "tables|rows",
     "tables": [{"id": "table-01-01", "label": "3", "center": [181,67], "radius_x": 8, "radius_y": 8}],
     "seats":  [{"id": "<opaque provider/seat id>", "center": [175,119], "label": "Ряд 1, место 3"}] }] }
```
- 404 if the performance has no hall plan (frontend shows "Схема зала недоступна").
- **Seat `id` is opaque** and must be the real inventory identifier (stable across requests). The frontend never derives numbers or table membership from order or coordinates; it shows `label` when provided — **please provide `label` for every seat** (row/place as the venue prints it).
- Coordinates are SVG user units, y down; every performance may have its own layout (the renderer is data-driven). A reference file with the current shape was supplied by the product owner; it is a test fixture only (no real ids/prices/availability).
- Cache-friendly (`ETag`/`Cache-Control`); geometry changes rarely.

### 2.2 `GET /api/performances/{perf_id}/seats` → live availability + authoritative prices
```json
{ "currency": "RUB",
  "seats": { "<seat_id>": {"status": "free|taken|held", "price_minor": 1200000} } }
```
`price_minor` = minor units (kopecks) as used by Telegram invoices. `held` = temporarily reserved by another buyer (UI treats as unavailable). Must reflect the source inventory; consider a short TTL cache (e.g. ≤ 10 s) and `availability_cached_at`.

### 2.3 `POST /api/performances/{perf_id}/orders` → create order + hold + invoice
Request: `{ "seat_ids": ["..."], "idempotency_key": "<uuid>" }` (max 6 seats unless the backend says otherwise → 422).
Server steps (atomic): authenticate user → verify seats belong to the performance and are `free` → **place a temporary hold** in the source system (or a hold table synchronised with it) with `expires_at` (suggest 10–15 min) → compute `total_minor` from authoritative prices → `createInvoiceLink` with currency, a single price line or per-seat lines, `payload = order_id` (opaque, not guessable) → persist order `awaiting_payment`.
Response `201`:
```json
{ "order_id": "ord_…", "status": "awaiting_payment", "expires_at": "2026-12-01T18:20:00+03:00",
  "currency": "RUB", "total_minor": 2400000,
  "invoice_url": "https://t.me/$…", "test_mode": false }
```
Errors: `401/403` auth; `404` no such performance; `409 {"detail":"seats_unavailable","unavailable_seat_ids":[…]}`; `422` bad input (empty list, >6 seats, unknown seat id); `503` inventory source unreachable.
**Idempotency:** same `idempotency_key` + same user + same seats while the order is non-terminal returns the same order (no second hold, no second invoice). Same key with different seats → 409.
The frontend compares `currency` and `total_minor` with what the customer saw; on mismatch it does not open the invoice and calls cancel.

### 2.4 `GET /api/orders/{order_id}` → order status (owner only; others get 404)
```json
{ "order_id": "ord_…", "status": "awaiting_payment|paid_pending_fulfilment|confirmed|cancelled|expired|failed",
  "currency": "RUB", "total_minor": 2400000, "expires_at": "…", "test_mode": false,
  "tickets": [{"id": "tkt_…", "seat_id": "…", "seat_label": "Ряд 1, место 3", "price_minor": 1200000}] }
```
`confirmed` is the **only** status the app treats as success, and only then shows tickets. The app polls this after Telegram reports `paid`/`pending`, then shows "обрабатывается" if it stays unconfirmed past a timeout (it never invents success).

### 2.5 `POST /api/orders/{order_id}/cancel` → release hold
Called by the app after cancellation or a rejected invoice. Idempotent; no-op for `confirmed`. Holds also expire server-side at `expires_at` regardless of the client.

### 2.6 (optional, for «Мои билеты») `GET /api/me/orders` → list of the user's confirmed orders/tickets.

## 3. Bot side (aiogram) — payment confirmation and ticket issuance
- **`pre_checkout_query`**: answer within Telegram's time limit (≈10 s). `ok=True` only if the order exists, belongs to `from_user`, is `awaiting_payment`, not expired, the hold is still valid, and `currency`/`total_amount` equal the stored order. Otherwise `ok=False` with a short Russian `error_message`. Re-verify availability in the source system here if the integration allows it.
- **`successful_payment`**: handle **idempotently** keyed by `telegram_payment_charge_id` (and `order_id` from `invoice_payload`): store the charge ids, set `paid_pending_fulfilment`, commit the seats in the source system, issue tickets, set `confirmed`. A repeated update must not issue a second ticket or double-commit. If commit fails, mark `failed`/needs-refund and alert the operator (refund via `refundStarPayment` for Stars, or provider-side refund).
- Never rely on the Mini App's `openInvoice` callback status for authorisation; it is a UI hint only.
- Optionally message the user in chat with the ticket details.

## 4. Data and operations notes
- Orders table (new): `id, user_telegram_id, performance_id, status, currency, total_minor, idempotency_key, invoice_payload, hold_expires_at, telegram_payment_charge_id, provider_payment_charge_id, test_mode, created_at, updated_at`; order items with `seat_id, price_minor, ticket_id`. This is **new schema** and needs the owner's approval; it must not become an independent seat inventory.
- Configuration: bot token and provider token only in server env; a `PAYMENTS_ENABLED` flag (default false) so endpoints can exist but refuse to create live invoices until sign-off; `TEST_MODE` flag echoed in responses.
- Do not log full invoice URLs, tokens, or personal data.
- Existing mock endpoints (`/api/orders`, `/select-seats`, generated demo `seats`) should be removed or isolated (see BACKEND_HANDOFF in Round 3); they are not used by this frontend and must not be confused with the new order flow.

## 5. Frontend behaviour already implemented against this contract
Typed client in `frontend/src/api/client.ts` (`api.purchase.*`), purchase state machine in `hooks/usePurchase.ts`, seat map in `components/HallMap`, MainButton + `openInvoice` wrapper in `telegram/webapp.ts`. Purchasing is **off** unless `VITE_PURCHASING_ENABLED=true`; with it on and the endpoints missing, the app shows "Покупка билетов пока недоступна" / "Схема зала недоступна" — never a fake success.
