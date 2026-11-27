// Типы данных — повторяют ответы FastAPI (backend/app/routers/*.py)

export type PerformanceStatus = "on_sale" | "sold_out" | "cancelled";

export interface Performance {
  id: number;
  show_id: number;
  starts_at: string; // ISO-строка, например "2026-12-04T19:30:00+03:00"
  ends_at?: string | null;
  scene: string; // "main" | "small" (или произвольный текст из админки)
  ticket_url: string; // ссылка на билетную систему для этого сеанса
  min_price: number | null;
  max_price: number | null;
  status: PerformanceStatus;
}

export interface CastMember {
  role: string;
  actor: string;
}

export interface Show {
  id: number;
  title: string;
  slug: string;
  short_description: string;
  description: string;
  poster_url: string;
  gallery: string[];
  duration_minutes: number;
  genre: string;
  age_rating: number;
  is_premiere: boolean;
  is_hit: boolean;
  is_world_premiere: boolean;
  is_family: boolean;
  author: string;
  director: string;
  cast: CastMember[];
  is_active: boolean;
  sort_order: number;
  rating_yandex?: number | null;
  // есть только в GET /api/shows (список)
  next_date?: string | null;
  price_from?: number | null;
  // есть в GET /api/shows/{id} и в админском списке
  performances?: Performance[];
}

/** Спектакль вместе с сеансами (ответ GET /api/shows/{id}) */
export type ShowWithPerformances = Show & { performances: Performance[] };

/** Ответ POST /api/auth/telegram */
export interface Me {
  telegram_id: number;
  first_name: string;
  username?: string | null;
  is_admin: boolean;
}

/** Тело запроса на создание/изменение спектакля (схема ShowIn) */
export type ShowInput = Omit<Show, "id" | "next_date" | "price_from" | "performances">;

/** Тело запроса на создание сеанса (схема PerformanceIn) */
export interface PerformanceInput {
  starts_at: string;
  ends_at?: string | null;
  scene: string;
  ticket_url: string;
  min_price: number;
  max_price: number;
  status: PerformanceStatus;
}
