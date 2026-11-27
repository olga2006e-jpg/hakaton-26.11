export interface Performance {
  id: number;
  show_id: number;
  starts_at: string;
  ends_at?: string | null;
  scene: string;
  ticket_url: string;
  min_price?: number | null;
  max_price?: number | null;
  status: "on_sale" | "sold_out" | "cancelled";
}

export interface Show {
  id: number;
  title: string;
  slug?: string;
  short_description: string;
  description: string;
  poster_url: string;
  gallery: string[];
  duration_minutes: number;
  genre: string;
  age_rating: number;
  is_premiere: boolean;
  director: string;
  cast: string[];
  is_active: boolean;
  sort_order: number;
  next_date?: string | null;
  price_from?: number | null;
  performances?: Performance[];
}

export interface Me {
  telegram_id: number;
  first_name: string;
  username?: string | null;
  is_admin: boolean;
}