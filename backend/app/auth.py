from datetime import datetime, timedelta, timezone

from aiogram.utils.web_app import safe_parse_webapp_init_data
from fastapi import Header, HTTPException

from . import config


def parse_user(init_data: str):
    try:
        data = safe_parse_webapp_init_data(config.BOT_TOKEN, init_data)
    except Exception:
        raise HTTPException(401, "Неверная подпись Telegram")
    if not data.user:
        raise HTTPException(401, "Нет данных пользователя")
    # защита от повторного использования старых данных
    if datetime.now(timezone.utc) - data.auth_date > timedelta(hours=24):
        raise HTTPException(401, "Данные устарели, откройте приложение заново")
    return data.user


def resolve_user_id(init_data: str, dev_telegram_id: int) -> int:
    """initData всегда приоритетнее: если он передан, проверяем только его (невалидный → 401).
    Dev-идентификатор принимается лишь при DEV_MODE=true и полном отсутствии initData."""
    if init_data:
        return parse_user(init_data).id
    if config.DEV_MODE and dev_telegram_id:
        return dev_telegram_id
    raise HTTPException(401, "Требуется авторизация через Telegram")


def require_admin(
    x_telegram_init_data: str = Header(default=""),
    x_dev_telegram_id: int = Header(default=0),
) -> int:
    uid = resolve_user_id(x_telegram_init_data, x_dev_telegram_id)
    if uid not in config.ADMIN_IDS:
        raise HTTPException(403, "Нет прав администратора")
    return uid
