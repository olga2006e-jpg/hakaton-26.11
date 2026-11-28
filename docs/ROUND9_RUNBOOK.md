# Round 9 — publications, Stories management, layout: runbook

## Install (clean machine)
```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt        # python-dotenv and segno are now two separate lines (fixed)
cd ../frontend && npm install
```

## Start
```bash
# backend (payments + API; use app.main:app for the API without payments)
cd backend && export $(grep -v '^#' .env | xargs)   # your local, uncommitted .env
uvicorn app.paymaster_sandbox:app --port 8000
# frontend
cd frontend && npm run dev
```
Environment is unchanged from Round 8 (`docs/ROUND8_RUNBOOK.md`). Nothing new is required for Stories: they live in the same SQLite DB and `MEDIA_DIR`.
`MEDIA_DIR` and `DB_PATH` must be on a persistent volume, otherwise uploaded photos/videos and stories disappear on redeploy.

## Publications — what an employee sees
Admin → **Публикации**: 1 show → 2 session (optional) → 3 text → 4 photo/video (optional) → 5 **«Так пост увидят в канале»** (message bubble with a separate **«Купить билет»** button underneath; no link in the text) → 6 **Отправка**:
1. **«Отправить пробный пост мне»** — the bot sends the exact same message only to the employee's own Telegram chat. Nothing reaches the channel. Use it to check the real appearance in Telegram before publishing. (The employee must have opened the bot at least once; otherwise Telegram refuses and the UI says so.)
2. **«Опубликовать в канале»** — confirmation dialog, then the post goes to `TELEGRAM_CHANNEL_ID`.
3. «Опубликовать вручную (без кнопки)» (collapsed): copy text / copy link. Says plainly that a manually pasted post has no button.

Technical contract (server side, `backend/app/routers/publications.py`):
- text → `sendMessage` with `reply_markup.inline_keyboard = [[{text:"Купить билет", url}]]` and `link_preview_options.is_disabled=true`
- photo → `sendPhoto`, video → `sendVideo` (`supports_streaming`), multipart, `caption` = text, same `reply_markup`
- the Mini App URL is **never** put in the text/caption (the server also strips it if an employee pastes it)
- URL: `https://t.me/<bot>/<app>?startapp=show_<id>` (no session) or `…=book_<show>_<performance>`

### Verify against a real channel (needs your bot + a private test channel; not possible from the build environment)
1. Make a private channel, add the bot as admin with "Post messages". Set `TELEGRAM_CHANNEL_ID` (`-100…`) in the backend `.env`, leave `PUBLICATION_DRY_RUN` unset.
2. Open the bot once in your own Telegram, admin → Публикации → pick a show with a session → «Отправить пробный пост мне». Expected: message with text only, a «Купить билет» button under it, no link preview card, no raw URL.
3. Repeat with a photo and a video.
4. Tap «Купить билет» on the phone: the Mini App must open on that exact session (or the show page when no session was chosen).
5. Only then «Опубликовать в канале» into the **test** channel.

## Stories management
Admin → **Истории** (new tab). Create / edit / delete, upload photo or video from the device (JPEG/PNG/WebP ≤ 10 MB, MP4/WebM ≤ 60 MB; same upload endpoint as posters), replace media, reorder (↑ ↓), show/hide, title (≤ 120), description (≤ 300), optional link to a show (and a session), preview before saving, photo duration 3–15 s (default 7). Video plays to its real end.
- Public: `GET /api/stories` → `{configured, items[]}`. Items are enabled stories in order; the linked show is embedded with live price / next date.
- `configured=false` (no stories were ever created) → the app shows the old poster-based stories, so nothing breaks on upgrade. After the first story is created only the employees' enabled stories are shown; if all are hidden the app opens the catalogue (never an empty screen).
- Story with a show → «Выбрать места» (same purchase path as before; with a session → straight to it). Without a show → just media + text.
- Admin API: `GET/POST /api/admin/stories`, `PUT/DELETE /api/admin/stories/{id}`, `PUT /api/admin/stories/reorder`. Admin only (server `is_admin`).
- Table `stories` is created additively on startup (no migration step, existing data untouched). Changes are visible immediately: no rebuild or restart.

## Tests
```bash
cd backend && pip install pytest httpx && python -m pytest -q     # 109 tests
cd frontend && npm run build                                      # tsc + vite
```
Browser/integration scripts used for this round are in the delivered `evidence/` folder.
