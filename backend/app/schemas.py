from pydantic import BaseModel


class ShowIn(BaseModel):
    title: str
    slug: str = ""
    short_description: str = ""
    description: str = ""
    poster_url: str = ""
    gallery: list[str] = []
    duration_minutes: int = 120
    genre: str = ""
    age_rating: int = 16
    is_premiere: bool = False
    director: str = ""
    cast: list[str] = []
    is_active: bool = True
    sort_order: int = 0


class PerformanceIn(BaseModel):
    starts_at: str  # ISO: "2026-12-12T19:00:00+03:00"
    ends_at: str | None = None
    scene: str = "Основная сцена"
    ticket_url: str = ""
    min_price: int | None = None
    max_price: int | None = None
    status: str = "on_sale"