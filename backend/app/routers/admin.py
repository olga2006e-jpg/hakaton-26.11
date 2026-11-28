import json

from fastapi import APIRouter, Depends, HTTPException

from ..auth import require_admin
from ..database import db, show_dict
from ..schemas import PerformanceIn, ShowIn

router = APIRouter(prefix="/api/admin", dependencies=[Depends(require_admin)], tags=["admin"])


def _show_fields(s: ShowIn) -> dict:
    d = s.model_dump()
    d["gallery_json"] = json.dumps(d.pop("gallery"), ensure_ascii=False)
    d["cast_json"] = json.dumps(d.pop("cast"), ensure_ascii=False)
    d["credits_json"] = json.dumps(d.pop("credits"), ensure_ascii=False)
    for flag in ("is_premiere", "is_hit", "is_world_premiere", "is_family", "is_active"):
        d[flag] = int(d[flag])
    d["slug"] = d["slug"] or d["title"].lower().replace(" ", "-")
    return d


@router.get("/shows")
def admin_shows():
    with db() as conn:
        result = []
        for r in conn.execute("SELECT * FROM shows ORDER BY sort_order, id").fetchall():
            d = show_dict(r)
            d["performances"] = [
                dict(p) for p in conn.execute(
                    "SELECT * FROM performances WHERE show_id = ? ORDER BY starts_at",
                    (r["id"],),
                ).fetchall()
            ]
            result.append(d)
    return result


@router.post("/shows")
def create_show(s: ShowIn):
    d = _show_fields(s)
    cols = ", ".join(d)
    marks = ", ".join("?" * len(d))
    with db() as conn:
        cur = conn.execute(f"INSERT INTO shows ({cols}) VALUES ({marks})", list(d.values()))
        row = conn.execute("SELECT * FROM shows WHERE id = ?", (cur.lastrowid,)).fetchone()
    return show_dict(row)


@router.patch("/shows/{show_id}")
def update_show(show_id: int, s: ShowIn):
    d = _show_fields(s)
    sets = ", ".join(f"{k} = ?" for k in d)
    with db() as conn:
        if not conn.execute("SELECT 1 FROM shows WHERE id = ?", (show_id,)).fetchone():
            raise HTTPException(404, "Спектакль не найден")
        conn.execute(f"UPDATE shows SET {sets} WHERE id = ?", [*d.values(), show_id])
        row = conn.execute("SELECT * FROM shows WHERE id = ?", (show_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Спектакль не найден")
    return show_dict(row)


@router.delete("/shows/{show_id}")
def delete_show(show_id: int):
    with db() as conn:
        conn.execute("UPDATE shows SET is_active = 0 WHERE id = ?", (show_id,))
    return {"ok": True}


@router.post("/shows/{show_id}/performances")
def create_performance(show_id: int, p: PerformanceIn):
    d = p.model_dump()
    d["show_id"] = show_id
    cols = ", ".join(d)
    marks = ", ".join("?" * len(d))
    with db() as conn:
        if not conn.execute("SELECT 1 FROM shows WHERE id = ?", (show_id,)).fetchone():
            raise HTTPException(404, "Спектакль не найден")
        cur = conn.execute(f"INSERT INTO performances ({cols}) VALUES ({marks})", list(d.values()))
        row = conn.execute("SELECT * FROM performances WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(row)


@router.patch("/performances/{perf_id}")
def update_performance(perf_id: int, p: PerformanceIn):
    d = p.model_dump()
    sets = ", ".join(f"{k} = ?" for k in d)
    with db() as conn:
        if not conn.execute("SELECT 1 FROM performances WHERE id = ?", (perf_id,)).fetchone():
            raise HTTPException(404, "Сеанс не найден")
        conn.execute(f"UPDATE performances SET {sets} WHERE id = ?", [*d.values(), perf_id])
        row = conn.execute("SELECT * FROM performances WHERE id = ?", (perf_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Сеанс не найден")
    return dict(row)


@router.delete("/performances/{perf_id}")
def delete_performance(perf_id: int):
    with db() as conn:
        conn.execute("DELETE FROM performances WHERE id = ?", (perf_id,))
    return {"ok": True}