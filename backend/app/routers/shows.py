from fastapi import APIRouter, HTTPException

from ..database import db, show_dict

router = APIRouter(prefix="/api", tags=["shows"])


@router.get("/shows")
def list_shows():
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
    return [show_dict(r) for r in rows]


@router.get("/shows/{show_id}")
def get_show(show_id: int):
    with db() as conn:
        row = conn.execute(
            "SELECT * FROM shows WHERE id = ? AND is_active = 1", (show_id,)
        ).fetchone()
        if not row:
            raise HTTPException(404, "Спектакль не найден")
        result = show_dict(row)
        result["performances"] = [
            dict(p) for p in conn.execute(
                "SELECT * FROM performances WHERE show_id = ? ORDER BY starts_at",
                (show_id,),
            ).fetchall()
        ]
    return result