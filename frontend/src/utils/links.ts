import type { Performance, Show } from "../api/types";
import { config } from "../config";
import { openTelegramLink } from "../telegram/webapp";

/**
 * Добавляем UTM-метки к ссылке покупки. По ним театр в отчётах билетной
 * системы увидит, сколько билетов продано именно из Telegram (критерий оценки №1).
 */
export function withUtm(url: string, showId: number, perfId?: number): string {
  try {
    const u = new URL(url);
    u.searchParams.set("utm_source", "telegram");
    u.searchParams.set("utm_medium", "miniapp");
    u.searchParams.set("utm_campaign", `show_${showId}`);
    if (perfId) u.searchParams.set("utm_content", `performance_${perfId}`);
    return u.toString();
  } catch {
    return url; // если ссылка кривая — отдаём как есть
  }
}

/**
 * Безопасная ссылка на билетную систему: только http(s). Пустая → общая страница из настроек.
 * Любая другая схема (javascript:, data:, tg:, file: …) и нераспознаваемый адрес → null:
 * такой сеанс мы не показываем как доступный для покупки. Относительные адреса (/demo-checkout.html)
 * разрешаем относительно текущего сайта.
 */
export function safeTicketLink(raw: string | null | undefined): string | null {
  const value = (raw ?? "").trim() || config.ticketsFallbackUrl;
  try {
    const u = new URL(value, window.location.origin);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Куда ведёт кнопка перехода к билетам: ticket_url сеанса + UTM-метки, либо null, если ссылка небезопасна */
export function ticketUrl(perf: Performance): string | null {
  const safe = safeTicketLink(perf.ticket_url);
  return safe ? withUtm(safe, perf.show_id, perf.id) : null;
}

/** Deep link для поста в канале: https://t.me/BOT/app?startapp=show_42 */
export function showDeepLink(showId: number): string | null {
  if (!config.botUsername) return null;
  return `https://t.me/${config.botUsername}/${config.appShortName}?startapp=show_${showId}`;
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
