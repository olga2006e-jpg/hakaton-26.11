"""Публикации в Telegram-канал: черновик из данных спектакля → правка → кнопка «Купить билет» (ссылка на Mini App) → отправка.
Только для администратора; явное подтверждение; защита от повторной отправки; токен бота и канал берутся из окружения."""
import hashlib
import mimetypes
import os
import re
import sqlite3
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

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
MAX_TEXT, MAX_CAPTION = 4096, 1024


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
    text = "\n".join(lines)
    return {"text": text[:MAX_CAPTION - 4], "link": mini_app_link(body.show_id, body.performance_id, body.compact), "compact": body.compact if body.performance_id else None, "button_text": BUTTON_TEXT}


class PublishIn(BaseModel):
    show_id: int
    performance_id: int | None = None
    text: str = Field(min_length=1, max_length=MAX_TEXT)
    media_url: str | None = None
    confirm: bool = False
    idempotency_key: str = Field(min_length=8, max_length=64)
    # channel — настоящая публикация; me — пробное сообщение в личный чат администратора (в канал ничего не уходит)
    target: str = Field(default="channel", pattern="^(channel|me)$")
    compact: bool = True  # режим запуска кнопки «Купить билет» для конкретного сеанса


def _media(url: str | None):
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
    with open(path, "rb") as f:
        return kind, (kind, m.group(1), f.read(), mimetypes.types_map.get("." + ext, "application/octet-stream"))


def _send(chat_id, kind, file, text: str, markup: dict):
    """Один и тот же вид сообщения для канала и для пробной отправки: подпись/текст БЕЗ ссылки, кнопка — InlineKeyboardMarkup, превью ссылок выключено."""
    if file:
        return call("sendPhoto" if kind == "photo" else "sendVideo", {"chat_id": chat_id, "caption": text, "reply_markup": markup, **({"supports_streaming": "true"} if kind == "video" else {})}, timeout=120, file=file)
    return call("sendMessage", {"chat_id": chat_id, "text": text, "reply_markup": markup, "link_preview_options": {"is_disabled": True}})


@router.post("/publish")
def publish(body: PublishIn, request: Request, admin_id: int = Depends(require_admin)):
    if not body.confirm:
        raise HTTPException(422, "Нужно подтвердить публикацию")
    link = mini_app_link(body.show_id, body.performance_id, body.compact)
    if not link:
        raise HTTPException(503, "Не настроено имя бота (BOT_USERNAME): ссылку на приложение собрать нельзя")
    for form in sorted(all_link_forms(body.show_id, body.performance_id), key=len, reverse=True):
        body.text = body.text.replace(form, "")
    body.text = body.text.strip()  # ссылка живёт только в кнопке, в тексте её быть не должно
    if not body.text:
        raise HTTPException(422, "В тексте не осталось ничего, кроме ссылки")
    if body.target == "channel" and not config.PUBLICATION_DRY_RUN and (not config.TELEGRAM_CHANNEL_ID or not config.BOT_TOKEN):
        raise HTTPException(503, "Канал для публикаций не настроен (TELEGRAM_CHANNEL_ID)")
    if body.target == "me" and not config.BOT_TOKEN:
        raise HTTPException(503, "Бот не настроен: пробное сообщение отправить нельзя")
    with db() as c:
        _get_show(c, body.show_id)
        if body.performance_id:
            _get_perf(c, body.show_id, body.performance_id)
    kind, file = _media(body.media_url)
    if len(body.text) > (MAX_CAPTION if kind else MAX_TEXT):
        raise HTTPException(422, f"Текст слишком длинный: до {MAX_CAPTION if kind else MAX_TEXT} знаков" + (" при фото или видео" if kind else ""))
    markup = {"inline_keyboard": [[{"text": BUTTON_TEXT, "url": link}]]}
    if body.target == "me":
        try:
            _send(admin_id, kind, file, body.text, markup)
        except TelegramError:
            raise HTTPException(502, "Не удалось отправить пробное сообщение. Откройте бота в Telegram, нажмите «Запустить» и повторите.")
        return {"status": "test_sent", "already": False, "message_id": None}
    chash = hashlib.sha256(f"{body.show_id}|{body.performance_id}|{body.text}|{body.media_url}".encode()).hexdigest()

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
            pub_id = c.execute("INSERT INTO publications (idem, show_id, performance_id, content_hash, status, created_by) VALUES (?,?,?,?,?,?)",
                               (body.idempotency_key, body.show_id, body.performance_id, chash, "sending", admin_id)).lastrowid

    if config.PUBLICATION_DRY_RUN:
        with db() as c:
            c.execute("UPDATE publications SET status='dry_run' WHERE id=?", (pub_id,))
        return {"status": "dry_run", "already": False, "message_id": None}

    try:
        res = _send(config.TELEGRAM_CHANNEL_ID, kind, file, body.text, markup)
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
