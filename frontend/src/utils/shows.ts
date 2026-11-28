// Бизнес-логика витрины: сеансы, категории билетов, бейджи.
import type { Performance, Show } from "../api/types";
import { isPast } from "./format";
import { safeTicketLink } from "./links";

/** Будущие сеансы, отсортированные по дате */
export function upcoming(performances: Performance[] = []): Performance[] {
  return performances
    .filter((p) => !isPast(p.starts_at) && p.status !== "cancelled")
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
}

/** Сеанс можно купить: в продаже, ещё не начался и у него безопасная ссылка на билетную систему */
export const isBuyable = (p: Performance) =>
  p.status === "on_sale" && !isPast(p.starts_at) && safeTicketLink(p.ticket_url) !== null;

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
