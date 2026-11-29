import { config } from "../config";
import { getInitData } from "../telegram/webapp";
import { mockApi } from "./mocks";
import type {
  PromoAdmin,
  PromoInput,
  PromoQuote,
  PublicConfig,
  PublicationConfig,
  PublicationContent,
  PublicationDraft,
  PublicationNormalized,
  PublicationSaved,
  PublicStories,
  StoryAdmin,
  StoryInput,
  PublicationResult,
  CheckoutOrder,
  HallLayout,
  Me,
  OrderStatus,
  Performance,
  PerformanceInput,
  SeatInventory,
  Show,
  ShowInput,
  ShowWithPerformances,
} from "./types";

/** Ошибка API с HTTP-статусом (0 = нет сети) */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Разобранное тело ответа (например, список занятых мест при 409) */
    public body?: unknown,
  ) {
    super(message);
  }
}

/**
 * Текст ошибки из ответа backend. Строка (HTTPException) показывается как есть. Ошибки проверки данных (422) FastAPI
 * присылает списком {msg, loc}: собираем из них читаемое сообщение, убирая служебный префикс Pydantic.
 */
function describeError(status: number, detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const msgs = detail
      .map((d) => {
        if (!d || typeof d !== "object") return "";
        const { msg, loc } = d as { msg?: unknown; loc?: unknown };
        if (typeof msg !== "string") return "";
        const text = msg.replace(/^Value error,\s*/i, "").trim();
        // имя поля из loc (["body", "duration_minutes"]) помогает понять, что поправить
        const field = Array.isArray(loc) ? loc[loc.length - 1] : undefined;
        return typeof field === "string" && field !== "body" ? `${field}: ${text}` : text;
      })
      .filter(Boolean);
    if (msgs.length > 0) return `Проверьте данные: ${[...new Set(msgs)].join("; ")}`;
  }
  return `Ошибка сервера (${status})`;
}

// Generic-функция: <T> — тип, который вернёт запрос (подставляется при вызове)
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (init.body) headers.set("Content-Type", "application/json");

  // По контракту: в КАЖДОМ запросе отправляем initData. Backend проверит подпись.
  const initData = getInitData();
  headers.set("X-Telegram-Init-Data", initData);
  // Вход без Telegram (только при DEV_MODE=true на backend)
  if (!initData && config.devTelegramId) headers.set("X-Dev-Telegram-Id", config.devTelegramId);

  let res: Response;
  try {
    res = await fetch(config.apiUrl + path, { ...init, headers });
  } catch {
    throw new ApiError(0, "Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.");
  }

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const message = describeError(res.status, body?.detail);
    throw new ApiError(res.status, message, body);
  }
  if (res.status === 204) return undefined as T; // успешный ответ без тела (удаление)
  return res.json() as Promise<T>;
}

const json = (data: unknown) => JSON.stringify(data);

/** Все методы API в одном объекте. Тот же интерфейс реализуют моки. */
export interface Api {
  getShows(): Promise<Show[]>;
  /** Истории главного экрана. Ошибка/404 — приложение показывает истории по афише. */
  getStories(): Promise<PublicStories>;
  getShow(id: number): Promise<ShowWithPerformances>;
  authTelegram(): Promise<Me>;
  /** Контакты кассы и ссылки на документы; ошибка не критична (экран использует запасные значения) */
  getPublicConfig(): Promise<PublicConfig>;
  /** Покупка в приложении (контракт предложен backend-команде; до его реализации эти методы вернут 404 → «покупка недоступна») */
  purchase: {
    /** Геометрия зала сеанса; null — схемы для этого сеанса нет */
    getHall(perfId: number): Promise<HallLayout | null>;
    getSeats(perfId: number): Promise<SeatInventory>;
    /** Создаёт заказ, удерживает места и возвращает invoice_url. Сумму считает только backend. */
    createOrder(perfId: number, seatIds: string[], idempotencyKey: string, promoCode?: string): Promise<CheckoutOrder>;
    /** Проверка промокода сервером для выбранных мест (ничего не резервирует). 404/501 — промокоды на сервере не поддерживаются. */
    quotePromo(perfId: number, seatIds: string[], code: string): Promise<PromoQuote>;
    getOrder(orderId: string): Promise<OrderStatus>;
    cancelOrder(orderId: string): Promise<void>;
  };
  admin: {
    getShows(): Promise<ShowWithPerformances[]>;
    createShow(data: ShowInput): Promise<Show>;
    updateShow(id: number, data: ShowInput): Promise<Show>;
    addPerformance(showId: number, data: PerformanceInput): Promise<Performance>;
    updatePerformance(id: number, data: PerformanceInput): Promise<Performance>;
    deletePerformance(id: number): Promise<{ ok: boolean }>;
    /** Копия спектакля: всегда скрытый черновик без сеансов; нужно явное подтверждение (confirm) */
    duplicateShow(id: number): Promise<Show>;
    /** Загрузка файла с устройства (тело запроса = файл). Требует эндпоинт POST /api/admin/media; без него — ApiError 404/405. */
    getPromos(): Promise<PromoAdmin[]>;
    savePromo(id: number | null, data: PromoInput): Promise<PromoAdmin>;
    deletePromo(id: number): Promise<{ ok: boolean }>;
    publications: {
      config(): Promise<PublicationConfig>;
      draft(showId: number, performanceId: number | null, compact?: boolean): Promise<PublicationDraft>;
      publish(body: PublicationContent & { idempotency_key: string; target?: "channel" | "me" }): Promise<PublicationResult>;
      normalize(body: PublicationContent): Promise<PublicationNormalized>;
      drafts: {
        list(): Promise<PublicationSaved[]>;
        save(body: PublicationContent, id?: number | null): Promise<PublicationSaved>;
        remove(id: number): Promise<void>;
      };
    };
    stories: {
      list(): Promise<StoryAdmin[]>;
      create(data: StoryInput): Promise<StoryAdmin>;
      update(id: number, data: StoryInput): Promise<StoryAdmin>;
      remove(id: number): Promise<void>;
      reorder(ids: number[]): Promise<void>;
    };
    uploadMedia(file: File, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<UploadedMedia>;
    /** Серверная подготовка видео для телефона (MP4/H.264, faststart). optimized=false — осталось исходное видео. */
    optimizeVideo(url: string): Promise<{ url: string; optimized: boolean; reason?: string }>;
  };
}

export interface UploadedMedia {
  url: string; // /media/<id>.<ext> — этот адрес и сохраняется в спектакле
  name: string;
  kind: "image" | "video";
  content_type: string;
  size: number;
}

/** Загрузка через XMLHttpRequest: только он показывает реальный прогресс отправки файла */
function uploadMediaHttp(file: File, onProgress: (f: number) => void, signal?: AbortSignal): Promise<UploadedMedia> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${config.apiUrl}/api/admin/media`);
    xhr.setRequestHeader("Accept", "application/json");
    const initData = getInitData();
    xhr.setRequestHeader("X-Telegram-Init-Data", initData);
    if (!initData && config.devTelegramId) xhr.setRequestHeader("X-Dev-Telegram-Id", config.devTelegramId);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onerror = () => reject(new ApiError(0, "Нет связи с сервером. Проверьте интернет и повторите загрузку."));
    xhr.onabort = () => reject(new ApiError(-1, "Загрузка отменена."));
    xhr.onload = () => {
      let body: { detail?: unknown } | UploadedMedia | null = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* не JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300 && body && "url" in body) {
        onProgress(1);
        resolve(body);
      } else {
        const detail = body && "detail" in body ? body.detail : undefined;
        reject(new ApiError(xhr.status, describeError(xhr.status, detail), body));
      }
    };
    signal?.addEventListener("abort", () => xhr.abort());
    xhr.send(file);
  });
}

const httpApi: Api = {
  getShows: () => request<Show[]>("/api/shows"),
  getStories: () => request<PublicStories>("/api/stories"),
  getShow: (id) => request<ShowWithPerformances>(`/api/shows/${id}`),
  authTelegram: () =>
    request<Me>("/api/auth/telegram", {
      method: "POST",
      body: json({ init_data: getInitData(), dev_telegram_id: Number(config.devTelegramId) || 0 }),
    }),
  getPublicConfig: () => request<PublicConfig>("/api/public-config"),
  purchase: {
    getHall: async (perfId) => {
      try {
        return await request<HallLayout>(`/api/performances/${perfId}/hall`);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
    getSeats: (perfId) => request<SeatInventory>(`/api/performances/${perfId}/seats`),
    createOrder: (perfId, seatIds, idempotencyKey, promoCode) =>
      request<CheckoutOrder>(`/api/performances/${perfId}/orders`, {
        method: "POST",
        // Суммы и цены клиент НЕ отправляет: их определяет backend по своим данным. Промокод — только строка, скидку считает сервер.
        body: json({ seat_ids: seatIds, idempotency_key: idempotencyKey, ...(promoCode ? { promo_code: promoCode } : {}) }),
      }),
    quotePromo: (perfId, seatIds, code) =>
      request<PromoQuote>(`/api/performances/${perfId}/promo/quote`, { method: "POST", body: json({ seat_ids: seatIds, code }) }),
    getOrder: (orderId) => request<OrderStatus>(`/api/orders/${encodeURIComponent(orderId)}`),
    cancelOrder: async (orderId) => {
      await request<unknown>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, { method: "POST" });
    },
  },
  admin: {
    getShows: () => request<ShowWithPerformances[]>("/api/admin/shows"),
    createShow: (data) => request<Show>("/api/admin/shows", { method: "POST", body: json(data) }),
    updateShow: (id, data) => request<Show>(`/api/admin/shows/${id}`, { method: "PATCH", body: json(data) }),
    addPerformance: (showId, data) =>
      request<Performance>(`/api/admin/shows/${showId}/performances`, { method: "POST", body: json(data) }),
    updatePerformance: (id, data) => request<Performance>(`/api/admin/performances/${id}`, { method: "PATCH", body: json(data) }),
    deletePerformance: (id) => request<{ ok: boolean }>(`/api/admin/performances/${id}`, { method: "DELETE" }),
    duplicateShow: (id) => request<Show>(`/api/admin/shows/${id}/duplicate`, { method: "POST", body: json({ confirm: true }) }),
    getPromos: () => request<PromoAdmin[]>("/api/admin/promos"),
    savePromo: (id, data) =>
      request<PromoAdmin>(id ? `/api/admin/promos/${id}` : "/api/admin/promos", { method: id ? "PATCH" : "POST", body: json(data) }),
    deletePromo: (id) => request<{ ok: boolean }>(`/api/admin/promos/${id}`, { method: "DELETE" }),
    publications: {
      config: () => request<PublicationConfig>("/api/admin/publications/config"),
      draft: (showId, performanceId, compact = true) =>
        request<PublicationDraft>("/api/admin/publications/draft", { method: "POST", body: json({ show_id: showId, performance_id: performanceId, compact }) }),
      publish: (body) =>
        request<PublicationResult>("/api/admin/publications/publish", { method: "POST", body: json({ ...body, confirm: true }) }),
      normalize: (body) => request<PublicationNormalized>("/api/admin/publications/normalize", { method: "POST", body: json(body) }),
      drafts: {
        list: () => request<PublicationSaved[]>("/api/admin/publications/drafts"),
        save: (body, id) => request<PublicationSaved>(id ? `/api/admin/publications/drafts/${id}` : "/api/admin/publications/drafts", { method: id ? "PUT" : "POST", body: json(body) }),
        remove: (id) => request<void>(`/api/admin/publications/drafts/${id}`, { method: "DELETE" }),
      },
    },
    stories: {
      list: () => request<StoryAdmin[]>("/api/admin/stories"),
      create: (data) => request<StoryAdmin>("/api/admin/stories", { method: "POST", body: json(data) }),
      update: (id, data) => request<StoryAdmin>(`/api/admin/stories/${id}`, { method: "PUT", body: json(data) }),
      remove: async (id) => {
        await request<unknown>(`/api/admin/stories/${id}`, { method: "DELETE" });
      },
      reorder: async (ids) => {
        await request<unknown>("/api/admin/stories/reorder", { method: "PUT", body: json({ ids }) });
      },
    },
    uploadMedia: uploadMediaHttp,
    optimizeVideo: (url) => request<{ url: string; optimized: boolean; reason?: string }>("/api/admin/media/optimize", { method: "POST", body: json({ url }) }),
  },
};

// VITE_USE_MOCKS=true → афиша работает без backend на тестовых данных; покупка в этом режиме недоступна
const baseApi: Api = config.useMocks ? mockApi : httpApi;

// Только vite dev (VITE_DEV_HALL_FIXTURE=true): схема зала и места из локального файла, чтобы можно было
// посмотреть интерфейс без backend. Создание заказов с тестовыми местами запрещено.
export const api: Api = config.devHallFixture
  ? {
      ...baseApi,
      purchase: {
        ...baseApi.purchase,
        getHall: async () => (await import("../dev/hallFixture")).fixtureLayout(),
        getSeats: async () => (await import("../dev/hallFixture")).fixtureInventory(),
        createOrder: async () => { throw new ApiError(503, "Покупка билетов пока недоступна."); },
        quotePromo: async () => { throw new ApiError(501, "Промокоды пока недоступны."); },
      },
    }
  : baseApi;
