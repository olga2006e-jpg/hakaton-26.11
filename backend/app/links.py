"""Ссылки на Mini App: единственное место, где они собираются (сотрудникам не нужно строить URL руками)."""
from . import config


def mini_app_link(show_id: int, performance_id: int | None = None, compact: bool = True) -> str:
    """https://t.me/<бот>/<приложение>?startapp=show_5  |  ссылка на сеанс:
    компактная  ...startapp=book_5_12&mode=compact   (окно Telegram открывается невысоким, приложение себя не раскрывает)
    обычная     ...startapp=book_5_12_full           (без mode: окно открывается как обычно, приложение раскрывается)
    Признак режима дублируется в start_param (_full), потому что Telegram не сообщает приложению параметр mode.
    Пусто, если бот не настроен."""
    if not config.BOT_USERNAME:
        return ""
    base = f"https://t.me/{config.BOT_USERNAME}/{config.MINI_APP_SHORT_NAME}?startapp="
    if not performance_id:
        return base + f"show_{int(show_id)}"
    if compact:
        return base + f"book_{int(show_id)}_{int(performance_id)}&mode=compact"
    return base + f"book_{int(show_id)}_{int(performance_id)}_full"


def all_link_forms(show_id: int, performance_id: int | None = None) -> list[str]:
    """Все виды ссылки на этот сеанс (включая прежнюю без mode): сервер убирает любую из текста поста, ссылка живёт только в кнопке"""
    forms = [mini_app_link(show_id, performance_id, True), mini_app_link(show_id, performance_id, False)]
    if performance_id:
        forms.append(forms[0].replace("&mode=compact", ""))
    return [f for f in dict.fromkeys(forms) if f]
