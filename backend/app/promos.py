"""Промокоды: проверка и расчёт скидки — только на сервере. Клиент присылает строку кода, сумму не присылает никогда."""
import json
import re
import sqlite3
from datetime import datetime, timezone

from .timeutil import try_parse_dt

CODE_RE = re.compile(r"^[A-Z0-9_-]{3,32}$")
HOLD_STATUSES = ("creating", "awaiting_payment", "checkout", "confirmed")
MIN_TOTAL_MINOR = 100  # после скидки к оплате остаётся не меньше 1 ₽ (Telegram не принимает нулевой счёт)


def normalize(code: str | None) -> str:
    return (code or "").strip().upper()


def _usage(conn, code: str, uid: int | None) -> tuple[int, int]:
    """Сколько раз код уже занят заказами (оплаченные и удерживающие места) всего и этим пользователем."""
    try:
        total = conn.execute(f"SELECT COUNT(*) FROM pm_test_orders WHERE promo_code=? AND status IN ({','.join('?' * len(HOLD_STATUSES))})", (code, *HOLD_STATUSES)).fetchone()[0]
        mine = 0
        if uid is not None:
            mine = conn.execute(f"SELECT COUNT(*) FROM pm_test_orders WHERE promo_code=? AND uid=? AND status IN ({','.join('?' * len(HOLD_STATUSES))})", (code, uid, *HOLD_STATUSES)).fetchone()[0]
        return total, mine
    except sqlite3.OperationalError:  # таблицы заказов ещё нет
        return 0, 0


def evaluate(conn, code: str, show_id: int, subtotal_minor: int, uid: int | None, exclude_order: str | None = None) -> dict:
    """{"valid": bool, "message": str|None, "discount_minor": int, "code": str}. Никаких исключений для «обычных» отказов."""
    code = normalize(code)
    bad = lambda msg: {"valid": False, "message": msg, "discount_minor": 0, "code": code}
    if not CODE_RE.fullmatch(code):
        return bad("Такого промокода нет.")
    row = conn.execute("SELECT * FROM promos WHERE code = ?", (code,)).fetchone()
    if not row or not row["is_active"]:
        return bad("Такого промокода нет.")
    now = datetime.now(timezone.utc)
    start, end = try_parse_dt(row["starts_at"]), try_parse_dt(row["expires_at"])
    if start and start > now:
        return bad("Промокод ещё не действует.")
    if end and end <= now:
        return bad("Срок действия промокода истёк.")
    shows = json.loads(row["show_ids"] or "[]")
    if shows and show_id not in shows:
        return bad("Промокод не подходит для этого спектакля.")
    if subtotal_minor < row["min_order_minor"]:
        return bad("Сумма заказа меньше минимальной для этого промокода.")
    total_used, my_used = _usage(conn, code, uid)
    if exclude_order:  # пересчёт уже созданного заказа не должен считать самого себя
        total_used = max(0, total_used - 1)
        my_used = max(0, my_used - 1)
    if row["max_uses"] is not None and total_used >= row["max_uses"]:
        return bad("Промокод уже использован максимальное число раз.")
    if row["max_uses_per_user"] is not None and my_used >= row["max_uses_per_user"]:
        return bad("Вы уже использовали этот промокод.")
    if row["kind"] == "percent":
        discount = subtotal_minor * row["value"] // 100
    else:
        discount = row["value"]
    discount = min(discount, subtotal_minor - MIN_TOTAL_MINOR)
    if discount <= 0:
        return bad("Скидка к этому заказу не применяется.")
    return {"valid": True, "message": None, "discount_minor": int(discount), "code": code}
