import { config } from "../config";
import { getInitData } from "../telegram/webapp";
import { mockApi } from "./mocks";
import type { Me, Performance, PerformanceInput, Show, ShowInput, ShowWithPerformances } from "./types";

/** Ошибка API с HTTP-статусом (0 = нет сети) */
export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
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
    const detail = body?.detail;
    const message = typeof detail === "string" ? detail : `Ошибка сервера (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return res.json() as Promise<T>;
}

const json = (data: unknown) => JSON.stringify(data);

/** Все методы API в одном объекте. Тот же интерфейс реализуют моки. */
export interface Api {
  getShows(): Promise<Show[]>;
  getShow(id: number): Promise<ShowWithPerformances>;
  authTelegram(): Promise<Me>;
  admin: {
    getShows(): Promise<ShowWithPerformances[]>;
    createShow(data: ShowInput): Promise<Show>;
    updateShow(id: number, data: ShowInput): Promise<Show>;
    addPerformance(showId: number, data: PerformanceInput): Promise<Performance>;
    deletePerformance(id: number): Promise<{ ok: boolean }>;
  };
}

const httpApi: Api = {
  getShows: () => request<Show[]>("/api/shows"),
  getShow: (id) => request<ShowWithPerformances>(`/api/shows/${id}`),
  authTelegram: () =>
    request<Me>("/api/auth/telegram", {
      method: "POST",
      body: json({ init_data: getInitData(), dev_telegram_id: Number(config.devTelegramId) || 0 }),
    }),
  admin: {
    getShows: () => request<ShowWithPerformances[]>("/api/admin/shows"),
    createShow: (data) => request<Show>("/api/admin/shows", { method: "POST", body: json(data) }),
    updateShow: (id, data) => request<Show>(`/api/admin/shows/${id}`, { method: "PATCH", body: json(data) }),
    addPerformance: (showId, data) =>
      request<Performance>(`/api/admin/shows/${showId}/performances`, { method: "POST", body: json(data) }),
    deletePerformance: (id) => request<{ ok: boolean }>(`/api/admin/performances/${id}`, { method: "DELETE" }),
  },
};

// VITE_USE_MOCKS=true → работаем без backend на демо-данных
export const api: Api = config.useMocks ? mockApi : httpApi;
