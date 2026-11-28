import { config } from "../config";

/**
 * Превращает poster_url из базы/админки в адрес картинки. Подмена афиш не требует правок кода:
 *  - полный адрес https://…           → как есть;
 *  - путь от корня /posters/play.jpg  → файл из frontend/public (или с VITE_POSTER_BASE_URL, если задан);
 *  - data:image/…                     → как есть;
 *  - всё остальное (javascript:, пустая строка) → "" (покажется запасная плитка).
 */
export function resolvePosterUrl(raw: string | null | undefined): string {
  const url = (raw ?? "").trim();
  if (!url) return "";
  if (/^https?:\/\//i.test(url) || /^data:image\//i.test(url)) return url;
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith("//")) return ""; // чужие схемы не пускаем
  return `${config.posterBaseUrl}/${url.replace(/^\/+/, "")}`;
}

/** Проверка поля «Ссылка на афишу» в админке: пусто, https://…, http://… или путь вида /posters/photo.jpg */
export function isValidPosterUrl(raw: string): boolean {
  const url = raw.trim();
  if (!url) return true;
  if (/\s/.test(url)) return false;
  return /^https?:\/\/[^/]+/i.test(url) || /^\/(?!\/)[^\s]+$/.test(url);
}
