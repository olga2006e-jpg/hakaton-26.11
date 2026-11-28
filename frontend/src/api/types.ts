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

// ---------- Схема зала, места и покупка (предложенный контракт: docs/BACKEND_PAYMENT_CONTRACT.md) ----------
// ВАЖНО: идентификаторы мест непрозрачны. Их выдаёт backend/билетная система; по порядку или координатам
// номера мест и привязку к столам выводить нельзя.

export type Point = [number, number];

export interface HallSeat {
  id: string;
  center: Point;
  /** Подпись места для зрителя (например «Ряд 3, место 5»), если её присылает backend */
  label?: string | null;
}

export interface HallTable {
  id: string;
  label?: string | null;
  center: Point;
  radius_x: number;
  radius_y: number;
}

export interface HallSector {
  id: string;
  label_ru: string;
  kind?: string;
  tables: HallTable[];
  seats: HallSeat[];
}

/** Геометрия зала конкретного сеанса (статичная, без цен и занятости). У разных сеансов может быть разная. */
export interface HallLayout {
  schema_version: number;
  stage: { label_ru: string; label_position: Point };
  exit?: { label_ru: string; label_position: Point } | null;
  obstacles: { polygon: Point[] }[];
  sectors: HallSector[];
}

export type SeatStatus = "free" | "taken" | "held";

/** Живая доступность и авторитетные цены (меняются, запрашиваются отдельно от геометрии) */
export interface SeatInventory {
  currency: string; // "RUB"
  seats: Record<string, { status: SeatStatus; price_minor: number }>; // цена в минимальных единицах (копейки)
}

export type OrderStatusValue =
  | "awaiting_payment"
  | "paid_pending_fulfilment"
  | "confirmed"
  | "cancelled"
  | "expired"
  | "failed";

export interface CheckoutOrder {
  order_id: string;
  status: OrderStatusValue;
  expires_at: string; // до какого времени удерживаются места
  currency: string;
  total_minor: number; // итог считает backend
  invoice_url: string; // ссылка из Bot API createInvoiceLink — только от backend
  test_mode?: boolean;
}

export interface OrderTicket {
  id: string;
  seat_id: string;
  seat_label?: string | null;
  price_minor: number;
}

export interface OrderStatus {
  order_id: string;
  status: OrderStatusValue;
  currency: string;
  total_minor: number;
  expires_at?: string | null;
  test_mode?: boolean;
  tickets?: OrderTicket[];
}
