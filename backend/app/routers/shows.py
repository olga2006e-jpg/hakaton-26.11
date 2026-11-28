import random
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Query

from .. import config
from ..database import db, show_dict
from ..schemas import safe_ticket_url
from ..timeutil import try_parse_dt

router = APIRouter(prefix="/api", tags=["shows"])

MONTHS = {
    "january": 1, "february": 2, "march": 3, "april": 4, "may": 5, "june": 6,
    "july": 7, "august": 8, "september": 9, "october": 10, "november": 11, "december": 12,
}


def public_perf(row) -> dict:
    """Сеанс для публичного API: небезопасные ссылки из старых записей не отдаём."""
    p = dict(row)
    try:
        p["ticket_url"] = safe_ticket_url(p.get("ticket_url") or "")
    except ValueError:
        p["ticket_url"] = ""
    return p


def is_bookable(p: dict, now: datetime) -> bool:
    """Будущий сеанс в продаже с действительной ссылкой на билеты."""
    start = try_parse_dt(p.get("starts_at"))
    if p.get("status") != "on_sale" or start is None or start <= now:
        return False
    if p.get("sales_mode") == "external":
        return bool(p.get("ticket_url"))  # оператору нужна ссылка именно на этот сеанс
    # нативная продажа: сеанс доступен, если на сервере включена оплата в Telegram или (как раньше) указана ссылка
    return config.NATIVE_PURCHASING or bool(p.get("ticket_url"))


@router.get("/shows")
def list_shows(month: str | None = Query(None)):
    now = datetime.now(timezone.utc)
    with db() as conn:
        shows = conn.execute(
            "SELECT * FROM shows WHERE is_active = 1 ORDER BY sort_order, id"
        ).fetchall()
        perfs: dict[int, list[dict]] = {}
        for r in conn.execute("SELECT * FROM performances").fetchall():
            perfs.setdefault(r["show_id"], []).append(public_perf(r))

    result = []
    for row in shows:
        s = show_dict(row)
        own = perfs.get(s["id"], [])
        upcoming = sorted(
            (p for p in own if is_bookable(p, now)),
            key=lambda p: try_parse_dt(p["starts_at"]),
        )
        s["next_date"] = upcoming[0]["starts_at"] if upcoming else None
        # Ближайший будущий сеанс независимо от статуса продажи (но не отменённый и не прошедший): для подписи «Ближайшая дата»
        future = sorted(
            (p for p in own if p.get("status") != "cancelled" and (try_parse_dt(p.get("starts_at")) or now) > now),
            key=lambda p: try_parse_dt(p["starts_at"]),
        )
        s["nearest_date"] = future[0]["starts_at"] if future else None
        prices = [p["min_price"] for p in upcoming if p.get("min_price") is not None]
        s["price_from"] = min(prices) if prices else None
        s["_scenes"] = {p.get("scene") for p in own}
        result.append(s)

    if month == "small":
        result = [s for s in result if "small" in s["_scenes"]]
    elif month in MONTHS:
        target = MONTHS[month]
        result = [s for s in result if s["next_date"] and try_parse_dt(s["next_date"]).month == target]

    for s in result:
        s.pop("_scenes", None)
    return result


@router.get("/shows/{show_id}")
def get_show(show_id: int):
    with db() as conn:
        row = conn.execute(
            "SELECT * FROM shows WHERE id = ? AND is_active = 1", (show_id,)
        ).fetchone()
        if not row:
            raise HTTPException(404, "Спектакль не найден")
        result = show_dict(row)
        perfs = [
            public_perf(p) for p in conn.execute(
                "SELECT * FROM performances WHERE show_id = ? ORDER BY starts_at",
                (show_id,),
            ).fetchall()
        ]
    if config.DEV_MODE:
        for p in perfs:
            p["seats"] = generate_demo_seats(p)
    result["performances"] = perfs
    return result


@router.get("/performances/{perf_id}")
def get_performance(perf_id: int):
    """Получить сеанс вместе со спектаклем."""
    with db() as conn:
        perf = conn.execute("SELECT * FROM performances WHERE id = ?", (perf_id,)).fetchone()
        if not perf:
            raise HTTPException(404, "Сеанс не найден")
        perf_dict = public_perf(perf)
        show = conn.execute(
            "SELECT * FROM shows WHERE id = ? AND is_active = 1", (perf_dict["show_id"],)
        ).fetchone()
        if not show:
            raise HTTPException(404, "Спектакль не найден")
    result = show_dict(show)
    if config.DEV_MODE:
        perf_dict["seats"] = generate_demo_seats(perf_dict)
    result["performance"] = perf_dict
    return result


# --- Демо-заглушки бронирования -------------------------------------------
# Это НЕ настоящая система бронирования: места генерируются случайно, заказы
# нигде не сохраняются. Доступны только при DEV_MODE=true, в production → 404.
# Покупка билетов идёт через внешний ticket_url.

def _require_dev():
    if not config.DEV_MODE:
        raise HTTPException(404, "Not Found")


def generate_demo_seats(perf: dict) -> list:
    """Генерирует демо-схему зала для сеанса (только DEV_MODE)."""
    min_p = perf.get("min_price") or 1200
    max_p = perf.get("max_price") or 3500
    categories = [
        ("parter", [1, 2, 3, 4], max_p),
        ("amphitheater", [5, 6, 7], (min_p + max_p) // 2),
        ("balcony", [8, 9], min_p),
    ]
    rnd = random.Random(perf["id"])  # стабильная генерация, без глобального seed
    rows_out = []
    for cat, row_nums, price in categories:
        for row_label in row_nums:
            seats = [
                {
                    "number": i,
                    "status": "occupied" if rnd.random() < 0.3 else "free",
                    "is_vip": cat == "parter" and 4 <= i <= 9,
                }
                for i in range(1, 13)
            ]
            rows_out.append({"row": str(row_label), "category": cat, "price": price, "seats": seats})
    return rows_out


@router.post("/performances/{perf_id}/select-seats", include_in_schema=False)
def select_seats_endpoint(perf_id: int, body: dict):
    _require_dev()
    seats = body.get("seats", [])
    return {
        "ok": True,
        "demo": True,
        "summary": {
            "show_title": "Спектакль",
            "performance_date": "2026-12-12T19:00:00+03:00",
            "seats": seats,
            "total": 2500 * len(seats),
        },
    }


@router.post("/orders", include_in_schema=False)
def create_order(body: dict):
    _require_dev()
    return {"order_id": f"DEMO-{uuid.uuid4().hex[:8].upper()}", "demo": True}
