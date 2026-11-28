import json
import sqlite3

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator, model_validator

from ..auth import require_admin
from ..database import db
from ..promos import CODE_RE, normalize
from ..timeutil import parse_dt

router = APIRouter(prefix="/api/admin/promos", dependencies=[Depends(require_admin)], tags=["admin-promos"])


class PromoIn(BaseModel):
    code: str
    kind: str = Field(pattern="^(percent|fixed)$")
    value: int = Field(gt=0)  # percent: 1…100; fixed: копейки
    starts_at: str | None = None
    expires_at: str | None = None
    max_uses: int | None = Field(None, ge=1)
    max_uses_per_user: int | None = Field(None, ge=1)
    min_order_minor: int = Field(0, ge=0)
    show_ids: list[int] = Field(default_factory=list, max_length=100)
    is_active: bool = True

    @field_validator("code")
    @classmethod
    def _code(cls, v: str) -> str:
        v = normalize(v)
        if not CODE_RE.fullmatch(v):
            raise ValueError("код: 3–32 символа, латинские буквы, цифры, «-» и «_»")
        return v

    @field_validator("starts_at", "expires_at")
    @classmethod
    def _dt(cls, v: str | None) -> str | None:
        if v is None or not v.strip():
            return None
        try:
            return parse_dt(v).isoformat()
        except ValueError:
            raise ValueError("ожидается дата в формате ISO 8601")

    @model_validator(mode="after")
    def _consistency(self):
        if self.kind == "percent" and not 1 <= self.value <= 100:
            raise ValueError("процент скидки — от 1 до 100")
        if self.kind == "fixed" and self.value < 100:
            raise ValueError("фиксированная скидка — не меньше 1 ₽ (100 копеек)")
        if self.starts_at and self.expires_at and parse_dt(self.expires_at) <= parse_dt(self.starts_at):
            raise ValueError("срок окончания должен быть позже начала")
        return self


def _row(r) -> dict:
    d = dict(r)
    d["show_ids"] = json.loads(d["show_ids"] or "[]")
    d["is_active"] = bool(d["is_active"])
    return d


def _values(p: PromoIn) -> dict:
    d = p.model_dump()
    d["show_ids"] = json.dumps(sorted(set(d["show_ids"])))
    d["is_active"] = int(d["is_active"])
    return d


@router.get("")
def list_promos():
    with db() as c:
        return [_row(r) for r in c.execute("SELECT * FROM promos ORDER BY id DESC").fetchall()]


@router.post("", status_code=201)
def create_promo(p: PromoIn):
    d = _values(p)
    try:
        with db() as c:
            cur = c.execute(f"INSERT INTO promos ({', '.join(d)}) VALUES ({', '.join('?' * len(d))})", list(d.values()))
            return _row(c.execute("SELECT * FROM promos WHERE id=?", (cur.lastrowid,)).fetchone())
    except sqlite3.IntegrityError:
        raise HTTPException(409, "Промокод с таким кодом уже есть")


@router.patch("/{promo_id}")
def update_promo(promo_id: int, p: PromoIn):
    d = _values(p)
    try:
        with db() as c:
            if not c.execute("SELECT 1 FROM promos WHERE id=?", (promo_id,)).fetchone():
                raise HTTPException(404, "Промокод не найден")
            c.execute(f"UPDATE promos SET {', '.join(f'{k}=?' for k in d)} WHERE id=?", [*d.values(), promo_id])
            return _row(c.execute("SELECT * FROM promos WHERE id=?", (promo_id,)).fetchone())
    except sqlite3.IntegrityError:
        raise HTTPException(409, "Промокод с таким кодом уже есть")


@router.delete("/{promo_id}")
def delete_promo(promo_id: int):
    with db() as c:
        c.execute("DELETE FROM promos WHERE id=?", (promo_id,))
    return {"ok": True}
