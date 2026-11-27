// Бизнес-логика витрины: сеансы, категории билетов, бейджи.
import type { Performance, Show } from "../api/types";
import { isPast } from "./format";

/** Будущие сеансы, отсортированные по дате */
export function upcoming(performances: Performance[] = []): Performance[] {
  return performances
    .filter((p) => !isPast(p.starts_at) && p.status !== "cancelled")
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
}

/** Сеанс можно купить: в продаже и ещё не начался */
export const isBuyable = (p: Performance) => p.status === "on_sale" && !isPast(p.starts_at);

export interface TicketCategory {
  id: "parter" | "amphitheater" | "balcony" | "standard";
  name: string;
  hint: string;
  price: number;
}

/**
 * Упрощённая схема зала: из min_price/max_price сеанса строим 3 категории
 * (так же делит зал демо-генератор на backend: ряды 1–4, 5–7, 8–9).
 * Конкретные места зритель выбирает уже в билетной системе.
 */
export function ticketCategories(p: Performance): TicketCategory[] {
  const min = p.min_price ?? p.max_price ?? 0;
  const max = p.max_price ?? min;
  if (min === max) return [{ id: "standard", name: "Стандарт", hint: "Любые свободные места", price: min }];
  const mid = Math.round((min + max) / 2 / 100) * 100;
  return [
    { id: "parter", name: "Партер", hint: "Ряды 1–4, ближе к сцене", price: max },
    { id: "amphitheater", name: "Амфитеатр", hint: "Ряды 5–7", price: mid },
    { id: "balcony", name: "Балкон", hint: "Ряды 8–9", price: min },
  ];
}

export interface Badge {
  text: string;
  tone: "accent" | "outline" | "dark";
}

export function showBadges(show: Show): Badge[] {
  const list: Badge[] = [];
  if (show.is_world_premiere) list.push({ text: "Мировая премьера", tone: "accent" });
  else if (show.is_premiere) list.push({ text: "Премьера", tone: "accent" });
  if (show.is_hit) list.push({ text: "Хит театра", tone: "dark" });
  if (show.is_family) list.push({ text: "Для всей семьи", tone: "outline" });
  return list;
}

export const MAX_TICKETS = 6;
