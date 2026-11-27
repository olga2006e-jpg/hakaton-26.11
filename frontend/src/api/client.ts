import { initDataRaw } from "../telegram";

const API = import.meta.env.VITE_API_URL ?? "http://localhost:8000";
const DEV_ID = import.meta.env.VITE_DEV_TELEGRAM_ID ?? "";

async function req(path: string, options: RequestInit = {}) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Telegram-Init-Data": initDataRaw(),
  };
  if (!initDataRaw() && DEV_ID) headers["X-Dev-Telegram-Id"] = String(DEV_ID);

  const res = await fetch(API + path, { ...options, headers });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.detail ?? `Ошибка ${res.status}`);
  }
  return res.json();
}

export const getShows = () => req("/api/shows");
export const getShow = (id: number | string) => req(`/api/shows/${id}`);
export const authTelegram = () =>
  req("/api/auth/telegram", {
    method: "POST",
    body: JSON.stringify({ init_data: initDataRaw(), dev_telegram_id: Number(DEV_ID) || 0 }),
  });

export const adminGetShows = () => req("/api/admin/shows");
export const adminCreateShow = (data: unknown) =>
  req("/api/admin/shows", { method: "POST", body: JSON.stringify(data) });
export const adminUpdateShow = (id: number, data: unknown) =>
  req(`/api/admin/shows/${id}`, { method: "PATCH", body: JSON.stringify(data) });
export const adminDeleteShow = (id: number) =>
  req(`/api/admin/shows/${id}`, { method: "DELETE" });
export const adminAddPerformance = (showId: number, data: unknown) =>
  req(`/api/admin/shows/${showId}/performances`, { method: "POST", body: JSON.stringify(data) });
export const adminDeletePerformance = (id: number) =>
  req(`/api/admin/performances/${id}`, { method: "DELETE" });