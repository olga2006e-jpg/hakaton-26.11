from datetime import datetime, timedelta, timezone

# Время театра: «наивные» даты без смещения считаем московскими
THEATRE_TZ = timezone(timedelta(hours=3))


def parse_dt(value: str) -> datetime:
    """ISO 8601 → aware datetime. Без смещения — Москва (UTC+3)."""
    dt = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    return dt if dt.tzinfo else dt.replace(tzinfo=THEATRE_TZ)


def try_parse_dt(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return parse_dt(value)
    except (TypeError, ValueError):
        return None
