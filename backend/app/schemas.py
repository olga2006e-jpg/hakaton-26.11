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
    is_hit: bool = False
    is_world_premiere: bool = False
    is_family: bool = False
    author: str = ""
    director: str = ""
    cast: list[dict] = []  # [{"role": "...", "actor": "..."}]
    is_active: bool = True
    sort_order: int = 0
    rating_yandex: float | None = None


class PerformanceIn(BaseModel):
    starts_at: str
    ends_at: str | None = None
    scene: str = "main"
    ticket_url: str = ""
    min_price: int = 1000
    max_price: int = 3500
    status: str = "on_sale"


class SeatSelection(BaseModel):
    seats: list[dict]  # [{"row": "1", "number": 5}, ...]


class OrderIn(BaseModel):
    performance_id: int
    seats: list[dict]
    name: str
    phone: str
    email: str
    payment_method: str = "card"