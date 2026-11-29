"""Публикации в Telegram-канал: черновик из данных спектакля → правка → кнопка «Купить билет» (ссылка на Mini App) → отправка.
Только для администратора; явное подтверждение; защита от повторной отправки; токен бота и канал берутся из окружения."""
import hashlib
import json
import mimetypes
import os
import re
import sqlite3
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from .. import entities as ent

from .. import config
from ..auth import require_admin
from ..database import db
from ..links import all_link_forms, mini_app_link
from ..telegram_api import TelegramError, call
from ..timeutil import THEATRE_TZ, try_parse_dt
from .media import NAME_RE

router = APIRouter(prefix="/api/admin/publications", tags=["admin-publications"], dependencies=[Depends(require_admin)])

BUTTON_TEXT = "Купить билет"
MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"]
SCENES = {"main": "Основная сцена", "small": "Малая сцена"}
MAX_TEXT, MAX_CAPTION, MAX_BUTTON = 4096, 1024, 64


def _when(iso: str) -> str:
    d = try_parse_dt(iso).astimezone(THEATRE_TZ)
    return f"{d.day} {MONTHS[d.month - 1]}, {d:%H:%M}"


def _get_show(c, show_id: int):
    row = c.execute("SELECT * FROM shows WHERE id=?", (show_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Спектакль не найден")
    return row


def _get_perf(c, show_id: int, perf_id: int):
    row = c.execute("SELECT * FROM performances WHERE id=? AND show_id=?", (perf_id, show_id)).fetchone()
    if not row:
        raise HTTPException(404, "Сеанс не найден у этого спектакля")
    return row


class DraftIn(BaseModel):
    show_id: int
    performance_id: int | None = None
    compact: bool = True  # только для ссылки на конкретный сеанс


@router.get("/config", dependencies=[Depends(require_admin)])
def publication_config():
    """Что настроено на сервере (значения секретов не отдаём)."""
    return {
        "channel_configured": bool(config.TELEGRAM_CHANNEL_ID),
        "bot_configured": bool(config.BOT_TOKEN),
        "link_configured": bool(config.BOT_USERNAME),
        "dry_run": config.PUBLICATION_DRY_RUN,
        "button_text": BUTTON_TEXT,
    }


@router.post("/draft", dependencies=[Depends(require_admin)])
def make_draft(body: DraftIn):
    with db() as c:
        s = _get_show(c, body.show_id)
        perf = _get_perf(c, body.show_id, body.performance_id) if body.performance_id else None
    lines = [s["title"].upper()]
    meta = ", ".join(x for x in [s["genre"], f"{s['age_rating']}+"] if x)
    if meta:
        lines.append(meta)
    if s["short_description"].strip():
        lines += ["", s["short_description"].strip()]
    if perf:
        place = SCENES.get(perf["scene"], perf["scene"] or "")
        lines += ["", f"📅 {_when(perf['starts_at'])}" + (f" · {place}" if place else "")]
        if perf["min_price"] is not None:
            lines.append(f"Билеты от {perf['min_price']} ₽")
    lines += ["", "Билеты — по кнопке ниже."]
    text = "\n".join(lines)[:MAX_CAPTION - 4]
    title_len = ent.utf16_len(lines[0])  # название спектакля — жирным (смещения в UTF-16)
    entities = [{"type": "bold", "offset": 0, "length": min(title_len, ent.utf16_len(text))}]
    return {"text": text, "entities": entities, "link": mini_app_link(body.show_id, body.performance_id, body.compact), "compact": body.compact if body.performance_id else None, "button_text": BUTTON_TEXT}


class EntityIn(BaseModel):
    type: str = Field(max_length=32)
    offset: int
    length: int
    url: str | None = Field(default=None, max_length=ent.MAX_URL + 1)
    language: str | None = Field(default=None, max_length=32)

    def dump(self) -> dict:
        d = {"type": self.type, "offset": self.offset, "length": self.length}
        if self.url is not None:
            d["url"] = self.url.strip()
        return d


class ContentIn(BaseModel):
    """Текст + MessageEntity + подпись кнопки: то, что редактирует администратор и что уходит в Telegram."""
    show_id: int
    performance_id: int | None = None
    text: str = Field(default="", max_length=MAX_TEXT)
    entities: list[EntityIn] = Field(default_factory=list, max_length=ent.MAX_ENTITIES + 1)  # старые клиенты поле не присылают
    button_text: str | None = Field(default=None, max_length=200)
    media_url: str | None = None
    compact: bool = True  # режим запуска кнопки для конкретного сеанса


class PublishIn(ContentIn):
    text: str = Field(min_length=1, max_length=MAX_TEXT)
    confirm: bool = False
    idempotency_key: str = Field(min_length=8, max_length=64)
    # channel — настоящая публикация; me — пробное сообщение в личный чат администратора (в канал ничего не уходит)
    target: str = Field(default="channel", pattern="^(channel|me)$")


def button_label(raw: str | None) -> tuple[str, list[str]]:
    """Подпись кнопки: пусто → «Купить билет»; до 64 знаков, одна строка, без управляющих символов. Ссылку подпись не определяет."""
    t = (raw or "").strip()
    if not t:
        return BUTTON_TEXT, []
    if re.search(r"[\x00-\x1f\x7f]", t):
        return t, ["В подписи кнопки не должно быть переносов строк и управляющих символов."]
    if len(t) > MAX_BUTTON:
        return t, [f"Подпись кнопки слишком длинная: {len(t)} из {MAX_BUTTON} знаков."]
    return t, []


def prepare(body: ContentIn, has_media: bool) -> dict:
    """Единственное место, где из введённого собирается итоговая публикация. Её же видит предпросмотр (/normalize) и получает Bot API."""
    link = mini_app_link(body.show_id, body.performance_id, body.compact)
    forms = sorted(all_link_forms(body.show_id, body.performance_id), key=len, reverse=True) if link else []
    entities = [e.dump() for e in body.entities]
    errors = ent.validate(body.text, entities)  # границы проверяем до вырезания ссылок
    if errors:
        text, entities = body.text, entities
    else:
        text, entities = ent.clean(body.text, entities, forms)  # ссылка живёт только в кнопке
    limit = MAX_CAPTION if has_media else MAX_TEXT
    if not errors:
        errors = ent.validate(text, entities, limit)
        if not text:
            errors.insert(0, "В тексте не осталось ничего, кроме ссылки" if body.text.strip() else "Введите текст публикации.")
    label, label_errors = button_label(body.button_text)
    return {"text": text, "entities": ent.to_payload(entities) if not errors else entities, "button_text": label, "link": link, "errors": errors + label_errors,
            "length": ent.utf16_len(text), "limit": limit}


def _raise(errors: list[str]):
    raise HTTPException(422, " ".join(errors))


def _media(url: str | None, read: bool = True):
    """Только файл, загруженный через кабинет (/media/<id>.<ext>): читаем с диска и отправляем в Bot API как файл."""
    if not url:
        return None, None
    m = re.fullmatch(r"/media/([0-9a-f]{32}\.(jpg|png|webp|mp4|webm))", url)
    if not m or not NAME_RE.fullmatch(m.group(1)):
        raise HTTPException(422, "Фото или видео нужно загрузить через кабинет")
    path = os.path.join(config.MEDIA_DIR, m.group(1))
    if not os.path.isfile(path):
        raise HTTPException(422, "Файл не найден на сервере")
    ext = m.group(2)
    kind = "video" if ext in ("mp4", "webm") else "photo"
    if not read:
        return kind, None
    with open(path, "rb") as f:
        return kind, (kind, m.group(1), f.read(), mimetypes.types_map.get("." + ext, "application/octet-stream"))


def _send(chat_id, kind, file, text: str, markup: dict, entities: list[dict] | None = None):
    """Один и тот же вид сообщения для канала и для пробной отправки: подпись/текст БЕЗ ссылки, кнопка — InlineKeyboardMarkup, превью ссылок выключено."""
    if file:
        return call("sendPhoto" if kind == "photo" else "sendVideo", {"chat_id": chat_id, "caption": text, **({"caption_entities": entities} if entities else {}), "reply_markup": markup, **({"supports_streaming": "true"} if kind == "video" else {})}, timeout=120, file=file)
    return call("sendMessage", {"chat_id": chat_id, "text": text, **({"entities": entities} if entities else {}), "reply_markup": markup, "link_preview_options": {"is_disabled": True}})


@router.post("/normalize")
def normalize(body: ContentIn):
    """Проверка без отправки: те же правила и тот же результат, что у публикации (текст, entities, подпись и ссылка кнопки)."""
    with db() as c:
        _get_show(c, body.show_id)
        if body.performance_id:
            _get_perf(c, body.show_id, body.performance_id)
    kind, _ = _media(body.media_url, read=False)
    pr = prepare(body, bool(kind))
    return {**pr, "method": ("sendPhoto" if kind == "photo" else "sendVideo") if kind else "sendMessage", "entities_field": "caption_entities" if kind else "entities"}


class DraftSave(ContentIn):
    pass


def _draft_row(r) -> dict:
    link = mini_app_link(r["show_id"], r["performance_id"], bool(r["compact"]))
    return {"id": r["id"], "show_id": r["show_id"], "performance_id": r["performance_id"], "compact": bool(r["compact"]), "text": r["text"],
            "entities": json.loads(r["entities_json"] or "[]"), "button_text": r["button_text"] or BUTTON_TEXT, "media_url": r["media_url"] or None,
            "link": link, "updated_at": r["updated_at"]}


def _save_draft(body: DraftSave, draft_id: int | None, admin_id: int):
    with db() as c:
        _get_show(c, body.show_id)
        if body.performance_id:
            _get_perf(c, body.show_id, body.performance_id)
    _media(body.media_url, read=False)
    entities = [e.dump() for e in body.entities]
    errors = ent.validate(body.text, entities) + button_label(body.button_text)[1]
    if errors:
        _raise(errors)
    vals = (body.show_id, body.performance_id, int(body.compact), body.text, json.dumps(entities, ensure_ascii=False), (body.button_text or "").strip(), body.media_url or "")
    with db() as c:
        if draft_id is None:
            draft_id = c.execute("INSERT INTO publication_drafts (show_id, performance_id, compact, text, entities_json, button_text, media_url, created_by) VALUES (?,?,?,?,?,?,?,?)", (*vals, admin_id)).lastrowid
        else:
            if not c.execute("SELECT 1 FROM publication_drafts WHERE id=?", (draft_id,)).fetchone():
                raise HTTPException(404, "Черновик не найден")
            c.execute("UPDATE publication_drafts SET show_id=?, performance_id=?, compact=?, text=?, entities_json=?, button_text=?, media_url=?, updated_at=datetime('now') WHERE id=?", (*vals, draft_id))
        return _draft_row(c.execute("SELECT * FROM publication_drafts WHERE id=?", (draft_id,)).fetchone())


@router.get("/drafts")
def list_drafts():
    with db() as c:
        return [_draft_row(r) for r in c.execute("SELECT * FROM publication_drafts ORDER BY updated_at DESC, id DESC LIMIT 50").fetchall()]


@router.post("/drafts")
def create_draft(body: DraftSave, admin_id: int = Depends(require_admin)):
    return _save_draft(body, None, admin_id)


@router.put("/drafts/{draft_id}")
def update_draft(draft_id: int, body: DraftSave, admin_id: int = Depends(require_admin)):
    return _save_draft(body, draft_id, admin_id)


@router.get("/drafts/{draft_id}")
def get_draft(draft_id: int):
    with db() as c:
        r = c.execute("SELECT * FROM publication_drafts WHERE id=?", (draft_id,)).fetchone()
    if not r:
        raise HTTPException(404, "Черновик не найден")
    return _draft_row(r)


@router.delete("/drafts/{draft_id}")
def delete_draft(draft_id: int):
    with db() as c:
        c.execute("DELETE FROM publication_drafts WHERE id=?", (draft_id,))
    return {"ok": True}


@router.post("/publish")
def publish(body: PublishIn, request: Request, admin_id: int = Depends(require_admin)):
    if not body.confirm:
        raise HTTPException(422, "Нужно подтвердить публикацию")
    kind, file = _media(body.media_url, read=False)
    pr = prepare(body, bool(kind))
    link = pr["link"]
    if not link:
        raise HTTPException(503, "Не настроено имя бота (BOT_USERNAME): ссылку на приложение собрать нельзя")
    if pr["errors"]:
        _raise(pr["errors"])
    body.text, entities, button = pr["text"], pr["entities"], pr["button_text"]
    if body.target == "channel" and not config.PUBLICATION_DRY_RUN and (not config.TELEGRAM_CHANNEL_ID or not config.BOT_TOKEN):
        raise HTTPException(503, "Канал для публикаций не настроен (TELEGRAM_CHANNEL_ID)")
    if body.target == "me" and not config.BOT_TOKEN:
        raise HTTPException(503, "Бот не настроен: пробное сообщение отправить нельзя")
    with db() as c:
        _get_show(c, body.show_id)
        if body.performance_id:
            _get_perf(c, body.show_id, body.performance_id)
    kind, file = _media(body.media_url)  # теперь читаем файл с диска
    markup = {"inline_keyboard": [[{"text": button, "url": link}]]}
    if body.target == "me":
        try:
            _send(admin_id, kind, file, body.text, markup, entities)
        except TelegramError:
            raise HTTPException(502, "Не удалось отправить пробное сообщение. Откройте бота в Telegram, нажмите «Запустить» и повторите.")
        return {"status": "test_sent", "already": False, "message_id": None}
    # Прежняя формула сохранена для простого текста с обычной кнопкой (старые записи продолжают находиться как дубли);
    # форматирование и своя подпись кнопки делают публикацию другой
    base = f"{body.show_id}|{body.performance_id}|{body.text}|{body.media_url}"
    if entities or button != BUTTON_TEXT:
        base += f"|{json.dumps(entities, ensure_ascii=False, sort_keys=True)}|{button}"
    chash = hashlib.sha256(base.encode()).hexdigest()
    ejson = json.dumps(entities, ensure_ascii=False)

    # Защита от дублей: тот же ключ — тот же результат; тот же текст в то же место за сутки — отказ
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        same = c.execute("SELECT * FROM publications WHERE idem=?", (body.idempotency_key,)).fetchone()
        if same:
            if same["status"] in ("posted", "dry_run"):
                return {"status": same["status"], "already": True, "message_id": same["message_id"]}
            if same["status"] == "sending":
                raise HTTPException(409, "Публикация уже отправляется")
            c.execute("UPDATE publications SET status='sending', error=NULL WHERE id=?", (same["id"],))
            pub_id = same["id"]
        else:
            dup = c.execute("SELECT 1 FROM publications WHERE content_hash=? AND status IN ('posted','sending') AND created_at > datetime('now','-1 day')", (chash,)).fetchone()
            if dup:
                raise HTTPException(409, "Такая публикация уже отправлена. Измените текст, если нужна новая.")
            pub_id = c.execute("INSERT INTO publications (idem, show_id, performance_id, content_hash, status, created_by, entities_json, button_text) VALUES (?,?,?,?,?,?,?,?)",
                               (body.idempotency_key, body.show_id, body.performance_id, chash, "sending", admin_id, ejson, button)).lastrowid

    if config.PUBLICATION_DRY_RUN:
        with db() as c:
            c.execute("UPDATE publications SET status='dry_run' WHERE id=?", (pub_id,))
        return {"status": "dry_run", "already": False, "message_id": None}

    try:
        res = _send(config.TELEGRAM_CHANNEL_ID, kind, file, body.text, markup, entities)
    except TelegramError:
        with db() as c:
            c.execute("UPDATE publications SET status='failed', error='telegram' WHERE id=?", (pub_id,))
        raise HTTPException(502, "Telegram не принял публикацию. Проверьте, что бот — администратор канала, и повторите.")
    mid = res.get("message_id") if isinstance(res, dict) else None
    with db() as c:
        c.execute("UPDATE publications SET status='posted', message_id=? WHERE id=?", (mid, pub_id))
    return {"status": "posted", "already": False, "message_id": mid}


@router.get("", dependencies=[Depends(require_admin)])
def recent():
    with db() as c:
        return [dict(r) for r in c.execute("SELECT id, show_id, performance_id, status, message_id, created_at FROM publications ORDER BY id DESC LIMIT 20").fetchall()]
