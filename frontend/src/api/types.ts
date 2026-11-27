export type PerformanceStatus = "on_sale" | "sold_out" | "cancelled";

export interface Performance {
  id: number;
  show_id: number;
  starts_at: string;          // ISO
  ends_at?: string | null;
  scene: "main" | "small";    // main = основная, small = малая сцена
  ticket_url: string;
  min_price: number;
  max_price: number;
  status: PerformanceStatus;
  seats?: SeatRow[];          // схема зала (опционально)
}

export interface SeatRow {
  row: string;                // "1", "2", ...
  category: "parter" | "amphitheater" | "balcony";
  price: number;
  seats: Seat[];
}

export interface Seat {
  number: number;
  status: "free" | "occupied" | "selected";
  is_vip?: boolean;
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
  director: string;
  author: string;
  cast: { role: string; actor: string }[];
  is_active: boolean;
  sort_order: number;
  next_date?: string | null;
  price_from?: number | null;
  performances?: Performance[];
  rating_yandex?: number;     // рейтинг Яндекс Афиши
}

export interface Me {
  telegram_id: number;
  first_name: string;
  username?: string | null;
  is_admin: boolean;
}

export interface OrderSummary {
  show_title: string;
  performance_date: string;
  seats: { row: string; number: number; price: number }[];
  total: number;
}