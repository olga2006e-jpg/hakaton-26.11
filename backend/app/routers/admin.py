import json
import threading
import time

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from ..auth import require_admin
from ..database import db, show_dict
from ..schemas import PerformanceIn, ShowIn
from ..timeutil import try_parse_dt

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


def _same_session_exists(conn, show_id: int, starts_at: str, scene: str | None, exclude_id: int | None = None) -> bool:
    """Тот же спектакль, то же время (с учётом часового пояса) и та же сцена — это дубль, а не новый сеанс."""
    t = try_parse_dt(starts_at)
    for r in conn.execute("SELECT id, starts_at, scene FROM performances WHERE show_id = ?", (show_id,)).fetchall():
        if r["id"] == exclude_id:
            continue
        if (r["scene"] or "") == (scene or "") and t is not None and try_parse_dt(r["starts_at"]) == t:
            return True
    return False


_DUP_LOCK = threading.Lock()
_RECENT_DUP: dict[int, float] = {}
DUP_WINDOW_S = 10  # повтор того же запроса (двойной тап, повторная отправка) в течение этого окна отклоняется


class DuplicateIn(BaseModel):
    confirm: bool = False


@router.post("/shows/{show_id}/duplicate", status_code=201)
def duplicate_show(show_id: int, body: DuplicateIn):
    """Копия спектакля — всегда СКРЫТЫЙ черновик (на витрину не попадает), без сеансов; файлы медиа не копируются (те же адреса).
    Требует явного подтверждения; повтор за секунды отклоняется."""
    if not body.confirm:
        raise HTTPException(422, "Нужно подтвердить создание копии")
    now = time.monotonic()
    with _DUP_LOCK:
        for k in [k for k, t in _RECENT_DUP.items() if now - t > DUP_WINDOW_S]:
            del _RECENT_DUP[k]
        if show_id in _RECENT_DUP:
            raise HTTPException(409, "Копия только что создана. Обновите список.")
        _RECENT_DUP[show_id] = now
    with db() as conn:
        src = conn.execute("SELECT * FROM shows WHERE id = ?", (show_id,)).fetchone()
        if not src:
            with _DUP_LOCK:
                _RECENT_DUP.pop(show_id, None)
            raise HTTPException(404, "Спектакль не найден")
        d = {k: src[k] for k in src.keys() if k != "id"}
        d["title"] = f"{src['title']} (копия)"[:200]
        d["slug"] = ""
        d["is_active"] = 0
        cols = ", ".join(d)
        cur = conn.execute(f"INSERT INTO shows ({cols}) VALUES ({', '.join('?' * len(d))})", list(d.values()))
        row = conn.execute("SELECT * FROM shows WHERE id = ?", (cur.lastrowid,)).fetchone()
    return show_dict(row)


@router.post("/shows/{show_id}/performances")
def create_performance(show_id: int, p: PerformanceIn):
    d = p.model_dump()
    d["show_id"] = show_id
    cols = ", ".join(d)
    marks = ", ".join("?" * len(d))
    with db() as conn:
        if not conn.execute("SELECT 1 FROM shows WHERE id = ?", (show_id,)).fetchone():
            raise HTTPException(404, "Спектакль не найден")
        if _same_session_exists(conn, show_id, p.starts_at, p.scene):
            raise HTTPException(409, "Такой сеанс уже есть: то же время и та же сцена")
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
        sid = conn.execute("SELECT show_id FROM performances WHERE id = ?", (perf_id,)).fetchone()["show_id"]
        if _same_session_exists(conn, sid, p.starts_at, p.scene, exclude_id=perf_id):
            raise HTTPException(409, "Такой сеанс уже есть: то же время и та же сцена")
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