import type { Show } from "../api/types";
import { config } from "../config";
import { openTelegramLink } from "../telegram/webapp";

/** Deep link для поста в канале: https://t.me/BOT/app?startapp=show_42, а для конкретного сеанса — book_42_7&mode=compact
 *  (ссылки на покупку просят компактный запуск; ссылки на спектакль — обычный) */
export function showDeepLink(showId: number, performanceId?: number | null, compact = true): string | null {
  if (!config.botUsername) return null;
  const base = `https://t.me/${config.botUsername}/${config.appShortName}?startapp=`;
  if (!performanceId) return `${base}show_${showId}`;
  return compact ? `${base}book_${showId}_${performanceId}&mode=compact` : `${base}book_${showId}_${performanceId}_full`;
}

/** Нативное окно «Поделиться» Telegram */
export function shareShow(show: Show): boolean {
  const link = showDeepLink(show.id);
  if (!link) return false;
  const text = `«${show.title}» — Покровка.Театр`;
  openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`);
  return true;
}

/** Копирование в буфер с запасным вариантом для старых WebView */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}
