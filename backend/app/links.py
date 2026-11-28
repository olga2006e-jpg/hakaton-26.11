"""Ссылки на Mini App: единственное место, где они собираются (сотрудникам не нужно строить URL руками)."""
from . import config


def mini_app_link(show_id: int, performance_id: int | None = None) -> str:
    """https://t.me/<бот>/<приложение>?startapp=show_5  |  ...startapp=book_5_12 (конкретный сеанс). Пусто, если бот не настроен."""
    if not config.BOT_USERNAME:
        return ""
    param = f"book_{int(show_id)}_{int(performance_id)}" if performance_id else f"show_{int(show_id)}"
    return f"https://t.me/{config.BOT_USERNAME}/{config.MINI_APP_SHORT_NAME}?startapp={param}"
