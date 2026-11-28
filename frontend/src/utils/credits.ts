import type { ProductionCredit, Show } from "../api/types";

/**
 * Постановочная группа для экрана спектакля.
 * Если backend присылает credits (структурированный список) — используем его.
 * Иначе (текущий контракт) собираем список из существующих полей author и director — старые данные продолжают работать.
 */
export function buildCredits(show: Pick<Show, "author" | "director" | "credits">): ProductionCredit[] {
  const fromApi = (show.credits ?? []).filter((c) => c && c.name?.trim() && c.role?.trim());
  if (fromApi.length > 0) return fromApi;
  const legacy: ProductionCredit[] = [];
  if (show.author?.trim()) legacy.push({ role: "Автор", name: show.author.trim() });
  if (show.director?.trim()) legacy.push({ role: "Режиссёр", name: show.director.trim() });
  return legacy;
}
