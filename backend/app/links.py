"""Ссылки на Mini App: единственное место, где они собираются (сотрудникам не нужно строить URL руками)."""
from . import config


def mini_app_link(show_id: int, performance_id: int | None = None) -> str:
    """https://t.me/<бот>/<приложение>?startapp=show_5  |  ...startapp=book_5_12 (конкретный сеанс; + &mode=compact). Пусто, если бот не настроен."""
    if not config.BOT_USERNAME:
        return ""
    param = f"book_{int(show_id)}_{int(performance_id)}" if performance_id else f"show_{int(show_id)}"
    base = f"https://t.me/{config.BOT_USERNAME}/{config.MINI_APP_SHORT_NAME}?startapp={param}"
    # Ссылки на покупку конкретного сеанса просят компактный режим запуска (Telegram сам решает, поддерживается ли он на устройстве);
    # прежние опубликованные ссылки без mode продолжают работать — они просто открываются как раньше
    return base + "&mode=compact" if performance_id else base


def legacy_link(show_id: int, performance_id: int | None = None) -> str:
    """Та же ссылка без mode=compact: сервер убирает и её из текста поста, если сотрудник вставил старую ссылку"""
    return mini_app_link(show_id, performance_id).replace("&mode=compact", "")
