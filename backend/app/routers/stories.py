"""«Истории» главного экрана: управляются сотрудниками отдельно от каталога спектаклей.
Медиа — только файлы, загруженные через кабинет (/media/<id>.<ext>). Изменения видны пользователям сразу: ни пересборки, ни перезапуска."""
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from ..auth import require_admin
from ..database import db
from .media import NAME_RE
from .shows import list_shows

router = APIRouter(prefix="/api/admin/stories", tags=["admin-stories"], dependencies=[Depends(require_admin)])
public_router = APIRouter(prefix="/api", tags=["stories"])

MIN_MS, MAX_MS, DEFAULT_MS = 3000, 15000, 7000
MEDIA_RE = re.compile(r"/media/([0-9a-f]{32}\.(jpg|png|webp|mp4|webm))")


def _kind(body) -> str:
    if body.kind == "poster":
        if not body.show_id:
            raise HTTPException(422, "Для афиши выберите спектакль")
        return "poster"
    url = body.media_url
    m = MEDIA_RE.fullmatch(url or "")
    if not m or not NAME_RE.fullmatch(m.group(1)):
        raise HTTPException(422, "Фото или видео нужно загрузить с устройства через кабинет")
    return "video" if m.group(2) in ("mp4", "webm") else "image"


class StoryIn(BaseModel):
    """kind: poster — афиша спектакля (медиа берётся из спектакля), media — своё фото/видео. Всё в одном списке и в одном порядке."""
    kind: str = Field(default="media", pattern="^(poster|media)$")
    title: str = Field(default="", max_length=120)
    description: str = Field(default="", max_length=300)
    media_url: str = ""
    duration_ms: int = Field(default=DEFAULT_MS, ge=MIN_MS, le=MAX_MS)
    show_id: int | None = None
    performance_id: int | None = None
    is_enabled: bool = True


class ReorderIn(BaseModel):
    ids: list[int]


def _check_links(c, body: StoryIn):
    if body.performance_id and not body.show_id:
        raise HTTPException(422, "Чтобы выбрать сеанс, выберите спектакль")
    if body.show_id and not c.execute("SELECT 1 FROM shows WHERE id=?", (body.show_id,)).fetchone():
        raise HTTPException(422, "Спектакль не найден")
    if body.performance_id and not c.execute("SELECT 1 FROM performances WHERE id=? AND show_id=?", (body.performance_id, body.show_id)).fetchone():
        raise HTTPException(422, "Этот сеанс относится к другому спектаклю")


def _row(r) -> dict:
    d = dict(r)
    d["is_enabled"] = bool(d["is_enabled"])
    return d


@router.get("")
def admin_list():
    with db() as c:
        return [_row(r) for r in c.execute("SELECT * FROM stories ORDER BY sort_order, id").fetchall()]


@router.post("", status_code=201)
def create(body: StoryIn):
    kind = _kind(body)
    with db() as c:
        _check_links(c, body)
        nxt = c.execute("SELECT COALESCE(MAX(sort_order), 0) + 1 FROM stories").fetchone()[0]
        sid = c.execute(
            "INSERT INTO stories (title, description, media_url, media_kind, duration_ms, show_id, performance_id, sort_order, is_enabled) VALUES (?,?,?,?,?,?,?,?,?)",
            (body.title.strip(), body.description.strip(), "" if kind == "poster" else body.media_url, kind, body.duration_ms, body.show_id, body.performance_id, nxt, int(body.is_enabled)),
        ).lastrowid
        return _row(c.execute("SELECT * FROM stories WHERE id=?", (sid,)).fetchone())


@router.put("/reorder")
def reorder(body: ReorderIn):
    with db() as c:
        existing = {r["id"] for r in c.execute("SELECT id FROM stories").fetchall()}
        if set(body.ids) != existing or len(body.ids) != len(existing):
            raise HTTPException(422, "Список историй изменился. Обновите страницу")
        for pos, sid in enumerate(body.ids, 1):
            c.execute("UPDATE stories SET sort_order=? WHERE id=?", (pos, sid))
    return {"ok": True}


@router.put("/{story_id}")
def update(story_id: int, body: StoryIn):
    kind = _kind(body)
    with db() as c:
        if not c.execute("SELECT 1 FROM stories WHERE id=?", (story_id,)).fetchone():
            raise HTTPException(404, "История не найдена")
        _check_links(c, body)
        c.execute(
            "UPDATE stories SET title=?, description=?, media_url=?, media_kind=?, duration_ms=?, show_id=?, performance_id=?, is_enabled=?, updated_at=datetime('now') WHERE id=?",
            (body.title.strip(), body.description.strip(), "" if kind == "poster" else body.media_url, kind, body.duration_ms, body.show_id, body.performance_id, int(body.is_enabled), story_id),
        )
        return _row(c.execute("SELECT * FROM stories WHERE id=?", (story_id,)).fetchone())


@router.delete("/{story_id}", status_code=204)
def delete(story_id: int):
    with db() as c:
        if c.execute("DELETE FROM stories WHERE id=?", (story_id,)).rowcount == 0:
            raise HTTPException(404, "История не найдена")


def _poster_of(show: dict) -> str:
    return (show.get("poster_url") or "").strip() or next((g for g in show.get("gallery") or [] if (g or "").strip()), "")


@public_router.get("/stories")
def public_stories():
    """configured=false — сотрудники ещё не создали ни одной истории: приложение показывает истории по афише, как раньше.
    Иначе — только включённые истории в заданном порядке; спектакль/сеанс подставляется актуальным (цена, ближайшая дата)."""
    with db() as c:
        total = c.execute("SELECT COUNT(*) FROM stories").fetchone()[0]
        rows = c.execute("SELECT * FROM stories WHERE is_enabled=1 ORDER BY sort_order, id").fetchall()
    shows = {s["id"]: s for s in list_shows()}
    items = []
    for r in rows:
        show = shows.get(r["show_id"]) if r["show_id"] else None
        if r["media_kind"] == "poster":
            # Афиша без активного спектакля или без картинки показать нечем — пропускаем (не пустой кадр)
            if not show or not _poster_of(show):
                continue
            media = {"kind": "image", "src": _poster_of(show)}
            kind = "poster"
        else:
            media = {"kind": r["media_kind"], "src": r["media_url"]}
            kind = "video" if r["media_kind"] == "video" else "photo"
        items.append({
            "id": r["id"], "kind": kind, "title": r["title"] or (show["title"] if kind == "poster" and show else ""),
            "description": r["description"], "media": media, "duration_ms": r["duration_ms"],
            "show": show, "performance_id": r["performance_id"] if show else None,
        })
    return {"configured": total > 0, "items": items}
