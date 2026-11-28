import type { CastMember, Show, ShowInput } from "../../api/types";

export const EMPTY_SHOW: ShowInput = {
  title: "",
  slug: "",
  short_description: "",
  description: "",
  poster_url: "",
  gallery: [],
  duration_minutes: 120,
  genre: "",
  age_rating: 16,
  is_premiere: false,
  is_hit: false,
  is_world_premiere: false,
  is_family: false,
  author: "",
  director: "",
  cast: [],
  is_active: true,
  sort_order: 0,
  rating_yandex: null,
  credits: [],
};

/** Show из API → тело запроса ShowIn (убираем лишние поля) */
export function toInput(show: Show): ShowInput {
  // Деструктуризация: вынимаем ненужные поля, остальное попадает в rest
  const { id: _id, performances: _p, next_date: _n, price_from: _pf, ...rest } = show;
  return { ...EMPTY_SHOW, ...rest, credits: rest.credits ?? [] };
}

/** Состав в текст: по строке на роль — «Роль — Актёр» */
export const castToText = (cast: CastMember[]) =>
  cast.map((c) => (c.role ? `${c.role} — ${c.actor}` : c.actor)).join("\n");

/** Текст обратно в массив. Разделитель: тире, минус или дефис с пробелами */
export function textToCast(text: string): CastMember[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [role, ...actor] = line.split(/\s+[—–-]\s+/);
      return actor.length ? { role: role.trim(), actor: actor.join(" — ").trim() } : { role: "", actor: role };
    });
}

/** "2026-12-04T19:30" (из input datetime-local) → "2026-12-04T19:30:00+03:00" (Москва) */
export const toMoscowIso = (local: string) => `${local}:00+03:00`;
