# Product exploration — video-first discovery and alternatives (Round 6)

Nothing in this document is implemented. It is an evaluation for the product owner. Payment integration and the Round 6
UI work come first; no feature below may delay or destabilize the purchase flow.

## 1. Critical review of the proposed «Видеоафиша»

**What it gets right:** theatre is an experience product — a poster and a genre label do a poor job of conveying tone. Ten
seconds of stage footage answers "is this for me?" faster than any text. A vertical feed is a familiar pattern.

**Where it is weak, for this project:**
- **Content dependency.** The feature is empty without vertical, short, rights-cleared clips per show (actors', composers'
  and director's consent; music rights). If three of ten shows have video, the feed feels broken. Content, not code, is the
  critical path — and nobody has confirmed any assets exist.
- **Platform cost.** Telegram's iOS WebView limits autoplay (muted + `playsinline` only), can't reliably prefetch, and many
  users are on mobile data. Per-show clips of 3–8 MB make "swipe through the feed" expensive. Needs poster frames, `preload="none"`,
  one active `<video>`, range requests, ideally HLS/CDN — none exist in the backend.
- **Backend gap.** No media storage, no upload, no `trailer_url` field. Admin "manage videos" is blocked on upload.
- **Intent mismatch.** A full-screen feed optimises time-on-screen, not tickets. It adds a second navigation model next to the
  catalogue, and the brief explicitly forbids social mechanics (likes/comments), so the retention loop that makes feeds work is absent.
- **Risk.** A new full-screen scroller with gesture handling and viewport quirks is the most likely thing to destabilize
  Telegram safe-area/viewport behaviour we just fixed.

**Verdict:** good *content type*, expensive *container*. Keep the asset idea, defer the feed. A single optional trailer on the
show page captures most of the value at ~10% of the cost and risk (see §3, concept C).

If the owner still wants the feed later, the technical shape is straightforward and compatible with the current code:
`/video` route, `IntersectionObserver` (threshold ≥ 0.7) to play only the visible item and pause others, `muted playsInline
preload="none"`, poster-first rendering, mount at most 3 items (virtualized), sound toggle (user gesture), per-item error/empty
states, CTA → `/booking/:id?perf=` (same flow), Telegram `BackButton`, `--viewport-h` and safe-area vars for height. Items = shows with a
`trailer_url` only (never empty cards).

## 2. Concepts

Scoring (1–5, higher is better): **Impact** = expected ticket conversion; **Effort** = ease of building (5 = trivial);
**Demo** = how convincing in a live demo; **Risk to core flow** (5 = none).

### A. «Подобрать вечер» — 3-question show picker (personalized selection)
1. **Problem:** first-time and occasional visitors can't tell which of 10 shows suits "a date", "with kids", "something light" and
   decide by default to leave. 2. **Conversion:** cuts choice overload; ends in a concrete show + date + seats. 3. **Vs. a ticketing site:**
   guided, conversational, ends in a ready seat selection instead of a filter sidebar. 4. **Complexity:** low–medium; deterministic scoring over
   existing fields (genre, age_rating, is_family, is_premiere, duration, nearest date, min price). 5. **Backend:** none for v1 (client-side over
   `/api/shows`). Optional later: `tags` (mood) per show. **Assets:** none. 6. **Realistic:** yes, ~1.5 days. 7. **Demo:** answer 3 taps →
   top-1 show card → "Лучшие места" pre-highlighted for the chosen party size → pay. Whole story in 30 s. 8. **Measure:** picker start→show
   open→seat screen→paid funnel; compare picker vs catalogue conversion; "no result" rate.

### B. «Лучшие места за мой бюджет» — party-size and budget-aware seating
1. **Problem:** the hall map is intimidating; people don't know where to sit for X rubles. 2. **Conversion:** removes the heaviest
   step. 3. **Vs. site:** a recommendation, not a map to decode (extends the Round 6 "Лучшие места"). 4. **Complexity:** low (extend the existing
   ranking with a budget cap and group sizes). 5. **Backend:** none beyond the seat/inventory endpoints; verified view metadata would improve it. 6. **Realistic:**
   yes, ~0.5 day on top of Round 6. 7. **Demo:** "нас 3, до 25 000 ₽" → three adjacent seats highlighted. 8. **Measure:** share of orders using the suggestion;
   seat-screen time-to-pay.

### C. Trailer on the show page (single optional video, not a feed)
1. **Problem:** a poster doesn't convey the show's feel. 2. **Conversion:** raises confidence at the exact decision screen. 3. **Vs. site:** native, muted
   autoplay-on-tap inside the app. 4. **Complexity:** low (one `<video>` with poster, `preload="none"`, tap to play). 5. **Backend:** `trailer_url` field (+ upload
   for admin management). **Assets:** one clip per show, rights cleared. 6. **Realistic:** yes if ≥3 clips exist (~0.5 day); otherwise skip. 7. **Demo:**
   needs real clips. 8. **Measure:** play rate, show-page→booking rate with vs without video.

### D. «Позвать с собой» — share the chosen seats with friends
1. **Problem:** group decisions stall in chats. 2. **Conversion:** turns one intent into 2–4 tickets; viral entry via `t.me` deep link. 3. **Vs. site:** Telegram-native
   sharing with a live link to the same performance. 4. **Complexity:** medium (deep link with `perf`; optional holding of seats needs backend). 5. **Backend:**
   share-only needs none; "friends pay their own seat" needs reservations per seat. 6. **Realistic:** share-link only: ~0.5 day; shared holds: no. 7. **Demo:** forward
   a card to a second device. 8. **Measure:** shares per order, orders from deep links with `perf`.

### E. Scarcity and timing signals from real inventory
1. **Problem:** no reason to buy now. 2. **Conversion:** "осталось 12 мест", "сегодня", "последний показ сезона" — only true values from inventory. 3. **Vs.
   site:** live, honest, per-category. 4. **Complexity:** low. 5. **Backend:** needs real inventory counts per performance (summary endpoint). 6. **Realistic:** after the
   inventory endpoint exists. 7. **Demo:** modest. 8. **Measure:** conversion by seats-left bucket. **Risk:** fake urgency would be a trust issue — must be exact.

### F. Post-purchase loop: bot reminder + «возьмите друга»
1. **Problem:** no-shows and no repeat visits. 2. **Conversion:** repeat/referral purchases. 3. **Vs. site:** Telegram bot is already the channel. 4. **Complexity:**
   medium (bot scheduler, templates). 5. **Backend:** reminders, consent/opt-out, ticket data. 6. **Realistic:** not in the remaining time. 7. **Demo:** weak (time-delayed).
   8. **Measure:** reminder→second purchase.

### G. Full «Видеоафиша» feed — see §1.

## 3. Ranking

| Concept | Impact | Effort (5 = easy) | Demo | Risk to core flow (5 = none) | Total /20 |
|---|---:|---:|---:|---:|---:|
| A. Подобрать вечер | 4 | 4 | 5 | 5 | **18** |
| B. Лучшие места по бюджету | 4 | 5 | 4 | 5 | **18** |
| C. Trailer on show page | 3 | 4 | 4* | 5 | **16** |
| D. Позвать с собой (link only) | 3 | 4 | 4 | 5 | **16** |
| E. Scarcity signals | 3 | 3 | 3 | 5 | 14 |
| G. Video feed | 4 | 1 | 5* | 2 | 12 |
| F. Bot reminders/referral | 3 | 2 | 2 | 4 | 11 |

\* only with real clips. A and B tie, but B is an incremental extension of work already done, so it is folded into A rather than counted as a separate feature.

## 4. Recommendation

**Primary: A + B as one feature — «Подобрать вечер».** Three taps (кто идёт / настроение / бюджет) → one recommended show and date →
`/booking/:id?perf=` with the best seats for that party size pre-highlighted (not reserved) → the existing native payment. It uses data and code that already exist,
needs no new backend or assets, never touches the payment path, and is the only candidate that shortens the whole journey from "I don't know what to see" to "paid".
It combines personalization, best-seat recommendation and frictionless purchase — the combination the brief asks about.

**Complementary (at most one): C — optional trailer on the show page**, shown only when a `trailer_url` exists. It keeps the video idea alive without the feed's
risks and gives A's recommended show a stronger finish. Do it only after the first clips and the media contract are confirmed.

Deferred: full feed (G), reminders (F), scarcity (E, needs inventory), sharing (D, cheap but secondary).

**Guardrails:** deterministic logic, no external AI; no copy that promises visibility or fit; recommendations never auto-reserve; every feature behind its own flag;
no change to usePurchase/createOrder paths.

## 5. Suggested measurement plan (when analytics exists)
Funnel events (no personal data): `picker_start`, `picker_result`, `show_open`, `seat_screen_open`, `best_seats_used`, `checkout_start`, `paid_confirmed`.
Compare conversion and time-to-pay for sessions that used the picker/best seats against those that did not, over the same weeks; for the trailer, play rate and show→booking.
An event endpoint or privacy-respecting counter does not exist yet; it needs backend work and a privacy decision.
