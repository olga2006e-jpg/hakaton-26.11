# Addendum to the Round 4 payment/inventory contract (for the backend owner)

Status: **proposal**. No backend file was modified. Items marked *schema* need the owner's approval because they add persisted data.
Source caveat: `core.telegram.org` could not be reached from the build environment; Telegram specifics below are from prior knowledge of the public docs and must be re-verified.

## 1. Hall geometry — extra fields the renderer now uses (all optional, backward compatible)
`GET /api/performances/{id}/hall` (Round 4 shape) additionally supports:

| Field | Meaning |
|---|---|
| `sectors[].local_bounds` `{x,y,width,height}` and `sectors[].transform` `{x,y,rotation_deg}` | The rounded **background plate** of a sector: the rectangle `local_bounds`, rotated by `rotation_deg` about the origin, then translated by `(x, y)` — exactly the convention of the supplied reference. Without them no plate is drawn. |
| `sectors[].kind` | `"rows"` → square seat markers, `"tables"` (or anything else) → round markers. The reference file does not state marker shapes; this mapping is an assumption — send an explicit value if the real plan differs. |
| `obstacles[]` | Polygons. Any polygon touching the one that contains the stage label is drawn as part of the **stage silhouette** (for the reference: two adjacent rectangles forming a "T"). Other polygons are drawn as dashed obstacles. |
| `price_tier_colors` `{ "<price_minor>": "#RRGGBB" }` | Colour per price category. **The supplied reference contains no colour data**, so the app currently uses a fallback palette (`#3f7fb0 #2f9a8a #b8861b #d0602a #ad283c`). Please supply the original colours here; invalid values are ignored. |
| `sectors[].seats[].label` | Printed row/seat designation. **Please send it for every seat**; without it the UI can describe a seat only by sector and price (we never infer numbers from order or coordinates). |

## 2. Production credits (*schema*)
Currently the UI renders `author` and `director` only. New optional field on **Show** (read in `GET /api/shows/{id}` and writable via admin `ShowIn`):
```json
"credits": [ { "role": "Художник по костюмам", "name": "…", "note": "…optional distinction…", "photo_url": "…optional, approved image only…" } ]
```
- Order is display order. Roles are free text (costume designer, lighting designer, choreographer, stage designer, …).
- `photo_url`: only images the theatre has approved; same URL rules as `poster_url` (absolute https or an allowed relative path). The UI hides a portrait that fails to load.
- Storage options (your call): a JSON text column on `shows` (like `cast`/`gallery` today) — simplest; or a `show_credits` table. Either is a schema change.
- **Compatibility:** while `credits` is absent/empty the UI builds the list from `author` + `director`, so nothing breaks before the backend ships it. The admin form does not edit credits yet (out of scope).
- Reminder: PATCH of a show still replaces omitted fields — the admin must send the complete payload including `credits` once it exists.

## 3. Test mode flag
`POST /api/performances/{id}/orders` and `GET /api/orders/{id}` should return `"test_mode": true|false`. The frontend **refuses to open an invoice** unless `test_mode` equals its own `VITE_PAYMENT_TEST_MODE` (test frontend ↔ test backend, live ↔ live) and cancels the order. A test backend must therefore always return `test_mode: true`.

## 4. Static inventory guard
The app never creates an order from static fixture data unless it is explicitly in test mode (and the fixture exists only in `vite dev`). The backend must independently refuse live charging for any inventory that is not synchronised with the authorised source.
