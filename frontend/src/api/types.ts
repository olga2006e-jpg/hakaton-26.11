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
  /** native — покупка в Telegram; external — у билетного оператора по ticket_url (по умолчанию native) */
  sales_mode?: "native" | "external";
  operator?: string;
}

export interface CastMember {
  role: string;
  actor: string;
}

/** Участник постановочной группы: роль, имя, пояснение и портрет (только утверждённые изображения) */
export interface ProductionCredit {
  role: string;
  name: string;
  /** Звание, отличие или пояснение, например «заслуженный деятель…» */
  note?: string | null;
  photo_url?: string | null;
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
  /**
   * Постановочная группа (необязательно, обратно совместимо). Если backend пока не присылает credits,
   * экран собирает список из author и director. Новое хранимое поле согласуется с backend-командой.
   */
  credits?: ProductionCredit[] | null;
  is_active: boolean;
  sort_order: number;
  rating_yandex?: number | null;
  /** Необязательно (backend пока не присылает): короткий ролик для историй. https-адрес или путь /media/…; без него показывается афиша */
  trailer_url?: string | null;
  /** Необязательно: откуда взяты сведения о спектакле (например, «сайт театра»); показывается мелким шрифтом в «О спектакле» */
  source_note?: string | null;
  // есть только в GET /api/shows (список)
  next_date?: string | null;
  /** Ближайший будущий сеанс (не отменён), даже если билеты на него не продаются; подпись «Ближайшая дата» */
  nearest_date?: string | null;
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
export type ShowInput = Omit<Show, "id" | "next_date" | "nearest_date" | "price_from" | "performances">;

/** Тело запроса на создание сеанса (схема PerformanceIn) */
export interface PerformanceInput {
  sales_mode?: "native" | "external";
  operator?: string;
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
  /** "tables" — места вокруг круглых столов (круглые маркеры), "rows" — обычные ряды (квадратные маркеры) */
  kind?: string;
  tables: HallTable[];
  seats: HallSeat[];
  /**
   * Фон сектора (скруглённая плашка): прямоугольник local_bounds, расположенный преобразованием transform
   * (сдвиг x,y и поворот rotation_deg вокруг начала координат) — так он лежит в файле-образце.
   */
  transform?: { x: number; y: number; rotation_deg: number } | null;
  local_bounds?: { x: number; y: number; width: number; height: number } | null;
}

/** Геометрия зала конкретного сеанса (статичная, без цен и занятости). У разных сеансов может быть разная. */
export interface HallLayout {
  schema_version: number;
  stage: { label_ru: string; label_position: Point };
  exit?: { label_ru: string; label_position: Point } | null;
  /** Контуры сцены и препятствий; смежные со сценой контуры образуют её силуэт (у образца — «Т») */
  obstacles: { polygon: Point[] }[];
  sectors: HallSector[];
  /** Цвета ценовых категорий (ключ — price_minor, значение — #RRGGBB). Если не заданы, берётся запасная палитра. */
  price_tier_colors?: Record<string, string> | null;
}

export type SeatStatus = "free" | "taken" | "held";

/** Живая доступность и авторитетные цены (меняются, запрашиваются отдельно от геометрии) */
export interface SeatInventory {
  /** "fixture" — статичные тестовые данные (только разработка): по ним покупка запрещена, кроме тестового режима */
  source?: "live" | "fixture";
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

export interface SupportInfo {
  phone?: string;
  email?: string;
  address?: string;
}

/** Статус доставки: sent — сервер подтвердил отправку; pending/failed — ещё не доставлено (повтор идёт); not_configured — отправка не настроена */
export type DeliveryStatus = "pending" | "sent" | "failed" | "gave_up" | "not_configured" | "no_email" | "none";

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
  /** Человекочитаемый номер заказа, например PT-000123 */
  number?: string;
  title?: string;
  starts_at?: string;
  tickets_count?: number;
  /** Почта, указанная при оплате (только владельцу заказа) */
  customer_email?: string | null;
  delivery?: { email: DeliveryStatus; telegram: DeliveryStatus };
  support?: SupportInfo;
}

/** Публичные сведения для оформления: контакты кассы и ссылки на документы (из настроек сервера) */
export interface PublicConfig {
  support: SupportInfo;
  privacy_url: string | null;
  terms_url: string | null;
}

export interface PromoAdmin {
  id: number;
  code: string;
  kind: "percent" | "fixed";
  value: number; // проценты или копейки
  starts_at: string | null;
  expires_at: string | null;
  max_uses: number | null;
  max_uses_per_user: number | null;
  min_order_minor: number;
  show_ids: number[];
  is_active: boolean;
  used_count: number;
}
export type PromoInput = Omit<PromoAdmin, "id" | "used_count">;

export interface PublicationEntity {
  type: "bold" | "italic" | "underline" | "strikethrough" | "spoiler" | "code" | "pre" | "text_link" | "blockquote" | "expandable_blockquote";
  offset: number; // UTF-16
  length: number;
  url?: string;
}
export interface PublicationDraft {
  text: string;
  /** Форматирование автотекста (название — жирным) */
  entities?: PublicationEntity[];
  link: string;
  /** Режим ссылки на сеанс: true — компактный (&mode=compact), false — обычный; null — ссылка на спектакль */
  compact?: boolean | null;
  button_text: string;
}
/** Содержимое публикации в том виде, в каком оно уходит в Telegram: текст + entities + подпись кнопки */
export interface PublicationContent {
  show_id: number;
  performance_id: number | null;
  text: string;
  entities: PublicationEntity[];
  button_text: string | null;
  media_url: string | null;
  compact: boolean;
}
export interface PublicationNormalized {
  text: string;
  entities: PublicationEntity[];
  button_text: string;
  link: string;
  errors: string[];
  length: number;
  limit: number;
  method: "sendMessage" | "sendPhoto" | "sendVideo";
  entities_field: "entities" | "caption_entities";
}
export interface PublicationSaved extends PublicationContent {
  id: number;
  link: string;
  updated_at: string;
}
export interface PublicationConfig {
  channel_configured: boolean;
  bot_configured: boolean;
  link_configured: boolean;
  dry_run: boolean;
  button_text: string;
}
export interface PublicationResult {
  status: "posted" | "dry_run" | "test_sent";
  already: boolean;
  message_id: number | null;
}

/**
 * Ответ сервера на проверку промокода. Все суммы считает backend (в минимальных единицах); клиент ничего не вычисляет.
 * Контракт предложен backend-команде (docs/BACKEND_PROMO_AND_VIDEO_CONTRACT.md) и пока не реализован.
 */
export interface PromoQuote {
  code: string;
  valid: boolean;
  /** Причина отказа для зрителя (на русском), если valid=false */
  message?: string | null;
  subtotal_minor: number;
  discount_minor: number;
  total_minor: number;
  currency: string;
}

/** История главного экрана (управляется в кабинете независимо от каталога) */
export interface StoryAdmin {
  id: number;
  title: string;
  description: string;
  media_url: string;
  /** poster — афиша спектакля (картинку берём из спектакля), image/video — собственное фото или ролик */
  media_kind: "poster" | "image" | "video";
  duration_ms: number; // только для фото и афиш
  show_id: number | null;
  performance_id: number | null;
  sort_order: number;
  is_enabled: boolean;
}
export type StoryInput = Pick<StoryAdmin, "title" | "description" | "media_url" | "duration_ms" | "show_id" | "performance_id" | "is_enabled"> & { kind: "poster" | "media" };
export const STORY_MIN_MS = 3000;
export const STORY_MAX_MS = 15000;
export const STORY_DEFAULT_MS = 7000;

/** Публичная история: спектакль подставлен сервером актуальным (цена, ближайшая дата) */
export interface PublicStory {
  id: number;
  kind: "poster" | "photo" | "video";
  title: string;
  description: string;
  media: { kind: "image" | "video"; src: string };
  duration_ms: number;
  show: Show | null;
  performance_id: number | null;
}
export interface PublicStories {
  /** false — сотрудники ещё не создали ни одной истории: показываем истории по афише */
  configured: boolean;
  items: PublicStory[];
}
