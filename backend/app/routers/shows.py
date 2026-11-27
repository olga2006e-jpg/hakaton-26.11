from fastapi import APIRouter, HTTPException, Query

from ..database import db, show_dict

router = APIRouter(prefix="/api", tags=["shows"])


@router.get("/shows")
def list_shows(month: str | None = Query(None)):
    with db() as conn:
        rows = conn.execute("""
            SELECT s.*,
                (SELECT MIN(p.starts_at) FROM performances p
                 WHERE p.show_id = s.id AND p.status = 'on_sale') AS next_date,
                (SELECT MIN(p.min_price) FROM performances p
                 WHERE p.show_id = s.id AND p.status = 'on_sale') AS price_from
            FROM shows s
            WHERE s.is_active = 1
            ORDER BY s.sort_order, s.id
        """).fetchall()
    result = [show_dict(r) for r in rows]

    # Фильтр по месяцу (упрощённо)
    if month == "small":
        # Малая сцена — спектакли, у которых есть сеансы на малой сцене
        with db() as conn:
            small_show_ids = {
                r["show_id"] for r in
                conn.execute("SELECT DISTINCT show_id FROM performances WHERE scene = 'small'").fetchall()
            }
        result = [s for s in result if s["id"] in small_show_ids]
    elif month:
        # Фильтр по месяцу: december, january и т.д.
        month_map = {
            "december": 12, "january": 1, "february": 2, "march": 3,
            "april": 4, "may": 5, "june": 6, "july": 7,
            "august": 8, "september": 9, "october": 10, "november": 11,
        }
        target_month = month_map.get(month)
        if target_month:
            filtered = []
            for s in result:
                if s.get("next_date"):
                    from datetime import datetime
                    d = datetime.fromisoformat(s["next_date"])
                    if d.month == target_month:
                        filtered.append(s)
            result = filtered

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
            dict(p) for p in conn.execute(
                "SELECT * FROM performances WHERE show_id = ? ORDER BY starts_at",
                (show_id,),
            ).fetchall()
        ]
        # Добавляем демо-схему зала для каждого сеанса
        for p in perfs:
            p["seats"] = generate_demo_seats(p)
        result["performances"] = perfs
    return result


def generate_demo_seats(perf: dict) -> list:
    """Генерирует демо-схему зала для сеанса."""
    rows_out = []
    categories = [
        ("parter", [1, 2, 3, 4], perf.get("max_price") or 3500),
        ("amphitheater", [5, 6, 7], (perf.get("min_price", 1200) + perf.get("max_price", 3500)) // 2),
        ("balcony", [8, 9], perf.get("min_price") or 1200),
    ]
    import random
    random.seed(perf["id"])  # стабильная генерация
    for cat, row_nums, price in categories:
        for row_label in row_nums:
            seats = []
            for i in range(1, 13):
                occupied = random.random() < 0.3
                seats.append({
                    "number": i,
                    "status": "occupied" if occupied else "free",
                    "is_vip": cat == "parter" and 4 <= i <= 9,
                })
            rows_out.append({
                "row": str(row_label),
                "category": cat,
                "price": price,
                "seats": seats,
            })
    return rows_out


@router.post("/performances/{perf_id}/select-seats")
def select_seats_endpoint(perf_id: int, body: dict):
    """Проверяет доступность мест и возвращает сводку."""
    seats = body.get("seats", [])
    # В реальном приложении — проверка в БД
    total = 0
    for s in seats:
        total += 2500  # демо-цена
    return {
        "ok": True,
        "summary": {
            "show_title": "Спектакль",
            "performance_date": "2026-12-12T19:00:00+03:00",
            "seats": seats,
            "total": total,
        }
    }


@router.post("/orders")
def create_order(body: dict):
    """Создаёт заказ (демо)."""
    import uuid
    order_id = f"TKT-{uuid.uuid4().hex[:8].upper()}"
    # В реальном приложении — запись в БД и интеграция с платёжкой
    return {"order_id": order_id}

@router.get("/performances/{perf_id}")
def get_performance(perf_id: int):
    """Получить сеанс вместе со спектаклем."""
    with db() as conn:
        perf = conn.execute(
            "SELECT * FROM performances WHERE id = ?", (perf_id,)
        ).fetchone()
        if not perf:
            raise HTTPException(404, "Сеанс не найден")
        perf_dict = dict(perf)
        show = conn.execute(
            "SELECT * FROM shows WHERE id = ? AND is_active = 1", (perf_dict["show_id"],)
        ).fetchone()
        if not show:
            raise HTTPException(404, "Спектакль не найден")
        result = show_dict(show)
        # Генерируем схему зала
        perf_dict["seats"] = generate_demo_seats(perf_dict)
        result["performance"] = perf_dict
    return result