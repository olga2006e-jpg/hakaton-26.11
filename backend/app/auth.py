from datetime import datetime, timedelta, timezone

from aiogram.utils.web_app import safe_parse_webapp_init_data
from fastapi import Header, HTTPException

from .config import ADMIN_IDS, BOT_TOKEN, DEV_MODE


def parse_user(init_data: str):
    try:
        data = safe_parse_webapp_init_data(BOT_TOKEN, init_data)
    except Exception:
        raise HTTPException(401, "Неверная подпись Telegram")
    if not data.user:
        raise HTTPException(401, "Нет данных пользователя")
    # защита от повторного использования старых данных
    if datetime.now(timezone.utc) - data.auth_date > timedelta(hours=24):
        raise HTTPException(401, "Данные устарели, откройте приложение заново")
    return data.user


def require_admin(
    x_telegram_init_data: str = Header(default=""),
    x_dev_telegram_id: int = Header(default=0),
) -> int:
    if DEV_MODE and x_dev_telegram_id:
        uid = x_dev_telegram_id
    else:
        uid = parse_user(x_telegram_init_data).id
    if uid not in ADMIN_IDS:
        raise HTTPException(403, "Нет прав администратора")
    return uid