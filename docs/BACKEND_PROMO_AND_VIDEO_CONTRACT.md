# Backend contract proposals — promo codes, media, admin (Round 6)

Status: **proposal, not implemented.** Reviewed against `origin/backend` @ `303de1d2ae65727541eb08170e6e575c009abc35`
(unchanged since the Round 5 integration). Nothing here was added to the shared backend. The frontend only calls these
endpoints when the matching switch is on, and treats 404/501 as "not supported".

## 1. Promo codes

The server is the only authority for validity, expiry, applicability, usage limits and money. The client never computes
a discount and never sends one.

### `POST /api/performances/{perf_id}/promo/quote`
Request: `{ "seat_ids": ["seat-03-09", …], "code": "TEST10" }` (auth: `X-Telegram-Init-Data`, same as orders).

Response `200` (always 200 for a well-formed request; business rejection is `valid:false`):
```json
{ "code": "TEST10", "valid": true, "message": null,
  "subtotal_minor": 1200000, "discount_minor": 120000, "total_minor": 1080000, "currency": "RUB" }
```
Rejection: `{ "valid": false, "message": "Срок действия промокода истёк.", "subtotal_minor": …, "discount_minor": 0, "total_minor": … }`.
`message` is Russian, safe to show. Suggested reasons: unknown code, expired, not yet active, not applicable to this
show/performance/category, per-user or global limit reached, minimum order not met.

Rules the backend must enforce:
- Prices come from the server's seat prices; `subtotal_minor` must equal the sum of those prices (the frontend rejects a
  quote whose subtotal differs from what it displays, and one with `total > subtotal` or `total < 0`).
- Quote is advisory and reserves nothing. It must not consume a usage.
- Rate-limit per user (frontend maps `429` to "try later"). Constant-time/uniform responses to resist code enumeration.
- Codes are case-insensitive; the frontend upper-cases input.

### `POST /api/performances/{perf_id}/orders` (existing contract, one optional field)
Add `promo_code?: string`. The server **re-validates** the code at order time, applies the discount itself, and returns
`total_minor` (already discounted) and the invoice for exactly that amount. Usage is consumed only when payment is
confirmed (or the order holds a usage until it expires/cancels — backend choice, document it).
The frontend compares `order.total_minor` with the total it displayed; on mismatch it cancels the order and does not open
the invoice (covered by a test).
The idempotency key must include the promo code (frontend does: a different code is a different order).

### Admin promo management (frontend UI not built — blocked on this)
`GET/POST /api/admin/promos`, `PATCH/DELETE /api/admin/promos/{id}` with `require_admin`:
`code`, `kind: percent|fixed`, `value`, `starts_at`, `expires_at`, `max_uses`, `max_uses_per_user`, `min_order_minor`,
`show_ids?`, `performance_ids?`, `price_tiers?`, `is_active`, read-only `used_count`.
Validation like the existing `ShowIn`/`PerformanceIn`: bounded lengths, `percent` in 1..100, no negative values.
Once available, the admin UI gets a "Промокоды" section in the existing `/admin` (frontend work ≈ 0.5 day).

## 2. Media (posters, credits photos, video)
- **File upload does not exist.** Today images are URLs (`poster_url`, `photo_url`). The admin UI keeps labelling them as
  addresses, not uploads. If uploads are wanted: `POST /api/admin/media` (multipart, `require_admin`), size/type allow-list
  (`image/jpeg|png|webp`, `video/mp4`), content sniffing, random file names, served from a dedicated static path with
  `Content-Type` fixed and `X-Content-Type-Options: nosniff`, optional CDN. Returns `{ "url": "/media/…" }`.
- **Video (optional, only if the video concept is approved):** `ShowIn.trailer_url?: https URL | /media path`,
  `trailer_poster_url?`, validated with the same `safe_ticket_url`-style allow-list (no `javascript:`/`data:`).

## 3. Admin role
No change. `is_admin` from `/api/auth/telegram` (signed initData + `ADMIN_IDS`) remains the only source of truth. Preview mode
("view as visitor") is frontend-only and does not touch authorization.

## 4. Still open from earlier rounds (unchanged)
Hall/seat/order/cancel endpoints, `createInvoiceLink`, bot `pre_checkout_query` / `successful_payment`, test/live separation,
`credits`, `price_tier_colors`: see `docs/BACKEND_PAYMENT_CONTRACT.md` and `docs/BACKEND_CONTRACT_ADDENDUM_R5.md`.

## 5. Update (Round 7): media upload is now implemented as a PROPOSAL branch
Local branch `proposal/backend-media-upload` (commit `c182d44`, based on `origin/backend` @ `303de1d`, **not pushed, not merged**):
`POST /api/admin/media` (raw body, `require_admin`, content sniffing, 10 MB images / 60 MB video, random ids, client filenames ignored),
`DELETE /api/admin/media/{name}`, public `GET /media/{name}` (strict name pattern, `nosniff`, sandbox CSP), `shows.trailer_url` (migration + validation),
11 tests, no new dependency. Needs backend-owner review before merge. Note: it stores files on local disk (`MEDIA_DIR`); a container without a persistent volume loses them.
