from typing import Literal
import re
from urllib.parse import urlsplit

from pydantic import BaseModel, Field, field_validator, model_validator

from .timeutil import parse_dt

AGE_RATINGS = {0, 5, 6, 12, 16, 18}
PerformanceStatus = Literal["on_sale", "sold_out", "cancelled"]


def safe_ticket_url(value: str) -> str:
    """Пустая строка — «ссылки нет» (сеанс не считается доступным к покупке).
    Иначе только http/https с хостом; javascript:, data:, file: и пр. → 422."""
    value = (value or "").strip()
    if not value:
        return ""
    if any(ord(c) < 33 for c in value):
        raise ValueError("ссылка содержит пробелы или управляющие символы")
    try:
        parts = urlsplit(value)
        host = parts.hostname
    except ValueError:
        raise ValueError("некорректная ссылка")
    if parts.scheme.lower() not in ("http", "https") or not host:
        raise ValueError("допускаются только ссылки http(s):// с указанным хостом")
    return value


def safe_media_url(value: str) -> str:
    """Адрес медиа: пусто, https://… или путь, выданный загрузкой (/media/<id>.<ext>). Остальное — 422."""
    value = (value or "").strip()
    if not value:
        return ""
    if re.fullmatch(r"/media/[0-9a-f]{32}\.(jpg|png|webp|mp4|webm)", value):
        return value
    if any(ord(c) < 33 for c in value):
        raise ValueError("адрес содержит пробелы или управляющие символы")
    parts = urlsplit(value)
    if parts.scheme.lower() != "https" or not parts.hostname:
        raise ValueError("допускаются https://-ссылки или файл, загруженный в кабинете")
    return value


class ShowIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    slug: str = ""
    short_description: str = ""
    description: str = ""
    poster_url: str = ""
    gallery: list[str] = []
    duration_minutes: int = Field(120, gt=0, le=24 * 60)
    genre: str = ""
    age_rating: int = 16
    is_premiere: bool = False
    is_hit: bool = False
    is_world_premiere: bool = False
    is_family: bool = False
    author: str = ""
    director: str = ""
    cast: list[dict] = []  # [{"role": "...", "actor": "..."}]
    is_active: bool = True
    sort_order: int = 0
    rating_yandex: float | None = Field(None, ge=0, le=10)
    trailer_url: str = ""  # ролик для историй: https:// или /media/<id>.mp4|webm

    @field_validator("title")
    @classmethod
    def _title(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("название не может быть пустым")
        return v

    @field_validator("trailer_url")
    @classmethod
    def _trailer(cls, v: str) -> str:
        v = safe_media_url(v)
        if v and not re.search(r"\.(mp4|webm)(\?|$)", v, re.I) and not v.startswith("/media/"):
            raise ValueError("ролик должен быть файлом .mp4 или .webm")
        return v

    @field_validator("age_rating")
    @classmethod
    def _age(cls, v: int) -> int:
        if v not in AGE_RATINGS:
            raise ValueError(f"допустимые значения: {sorted(AGE_RATINGS)}")
        return v


class PerformanceIn(BaseModel):
    starts_at: str
    ends_at: str | None = None
    scene: str = "main"
    ticket_url: str = ""
    min_price: int = Field(1000, ge=0)
    max_price: int = Field(3500, ge=0)
    status: PerformanceStatus = "on_sale"

    @field_validator("starts_at", "ends_at")
    @classmethod
    def _iso(cls, v: str | None) -> str | None:
        if v is None or (isinstance(v, str) and not v.strip()):
            return None
        try:
            return parse_dt(v).isoformat()  # нормализуем к ISO со смещением
        except ValueError:
            raise ValueError("ожидается дата в формате ISO 8601")

    @field_validator("ticket_url")
    @classmethod
    def _url(cls, v: str) -> str:
        return safe_ticket_url(v)

    @model_validator(mode="after")
    def _consistency(self):
        if self.starts_at is None:
            raise ValueError("starts_at обязателен")
        if self.ends_at and parse_dt(self.ends_at) <= parse_dt(self.starts_at):
            raise ValueError("ends_at должен быть позже starts_at")
        if self.min_price > self.max_price:
            raise ValueError("min_price не может быть больше max_price")
        return self
