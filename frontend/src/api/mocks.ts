// Демо-данные для режима VITE_USE_MOCKS=true (копия backend/app/seed.py).
// Позволяют показать приложение без запущенного backend.
import { ApiError, type Api } from "./client";
import type { Performance, Show, ShowWithPerformances } from "./types";

const base = {
  slug: "",
  gallery: [],
  is_premiere: false,
  is_hit: false,
  is_world_premiere: false,
  is_family: false,
  is_active: true,
  rating_yandex: null,
};

let shows: Show[] = [
  {
    ...base,
    id: 1,
    title: "Обыкновенное чудо",
    short_description: "Первый музыкальный спектакль в истории театра",
    description:
      "Первый в истории «Покровка.Театр» музыкальный спектакль по мотивам пьесы Евгения Шварца.\n\n" +
      "История любви, неподвластной даже волшебнику, с авторской музыкой, яркими вокальными и танцевальными номерами.\n\n" +
      "Зрители сидят за столиками в атмосфере театра-кабаре.",
    poster_url: "/posters/obyknovennoe-chudo.jpg",
    duration_minutes: 120,
    genre: "Музыкальный спектакль",
    age_rating: 16,
    is_premiere: true,
    author: "Евгений Шварц",
    director: "Ася Желвакова",
    cast: [
      { role: "Волшебник", actor: "Андрей Сумцов" },
      { role: "Жена Волшебника", actor: "Арина Селезнёва" },
      { role: "Медведь", actor: "Дмитрий Росляков" },
      { role: "Король", actor: "Евгений Булдаков" },
      { role: "Принцесса", actor: "Алиса Шиханова" },
    ],
    sort_order: 0,
    rating_yandex: 9.5,
  },
  {
    ...base,
    id: 2,
    title: "Анна Каренина",
    short_description: "Драма · Мультимедиа спектакль",
    description:
      "Первый в России драматический мультимедиа спектакль.\n\n" +
      "История любви и страсти в двух действиях. Авторы смещают акцент с темы измены на принятие человека таким, какой он есть.",
    poster_url: "/posters/anna-karenina.jpg",
    duration_minutes: 165,
    genre: "Драма",
    age_rating: 16,
    is_hit: true,
    author: "Лев Толстой",
    director: "Дмитрий Бикбаев",
    cast: [
      { role: "Анна Каренина", actor: "Мария Волкова" },
      { role: "Алексей Каренин", actor: "Максим Дахненко" },
      { role: "Алексей Вронский", actor: "Олег Парменов" },
    ],
    sort_order: 1,
    rating_yandex: 9.9,
  },
  {
    ...base,
    id: 3,
    title: "Москва. Сумерки",
    short_description: "Готический водевиль",
    description: "Готический водевиль по мотивам произведений Алексея Толстого. Мистическая Москва на стыке эпох.",
    poster_url: "/posters/moskva-summerki.jpg",
    duration_minutes: 140,
    genre: "Водевиль",
    age_rating: 12,
    is_hit: true,
    author: "Алексей Толстой",
    director: "Дмитрий Бикбаев",
    cast: [],
    sort_order: 2,
    rating_yandex: 9.6,
  },
  {
    ...base,
    id: 4,
    title: "Конёк-горбунок",
    short_description: "Сказка для всей семьи",
    description: "Музыкально-драматическая феерия по мотивам сказки П. Ершова. Для всей семьи.",
    poster_url: "/posters/konyok-gorbunok.jpg",
    duration_minutes: 90,
    genre: "Сказка",
    age_rating: 5,
    is_family: true,
    author: "Пётр Ершов",
    director: "",
    cast: [],
    sort_order: 3,
  },
];

let performances: Performance[] = [
  [1, 1, "2026-12-04T19:30:00+03:00", "main", 1800, 4500, "on_sale"],
  [2, 1, "2026-12-05T19:30:00+03:00", "main", 1800, 4500, "on_sale"],
  [3, 2, "2026-12-19T19:00:00+03:00", "main", 2000, 5000, "on_sale"],
  [4, 2, "2026-12-20T19:00:00+03:00", "main", 2000, 5000, "on_sale"],
  [5, 3, "2026-12-08T19:00:00+03:00", "main", 1500, 3500, "on_sale"],
  [6, 3, "2027-01-15T19:00:00+03:00", "main", 1500, 3500, "sold_out"],
  [7, 4, "2026-12-06T12:00:00+03:00", "small", 800, 1500, "on_sale"],
  [8, 4, "2026-12-06T15:00:00+03:00", "small", 800, 1500, "on_sale"],
].map(([id, show_id, starts_at, scene, min_price, max_price, status]) => ({
  id: id as number,
  show_id: show_id as number,
  starts_at: starts_at as string,
  scene: scene as string,
  ticket_url: "",
  min_price: min_price as number,
  max_price: max_price as number,
  status: status as Performance["status"],
}));

let nextId = 100;
const wait = <T,>(value: T) => new Promise<T>((r) => setTimeout(() => r(structuredClone(value)), 350));

const perfsOf = (showId: number) =>
  performances.filter((p) => p.show_id === showId).sort((a, b) => a.starts_at.localeCompare(b.starts_at));

const withPerfs = (s: Show): ShowWithPerformances => ({ ...s, performances: perfsOf(s.id) });

export const mockApi: Api = {
  getShows: () =>
    wait(
      shows
        .filter((s) => s.is_active)
        .map((s) => {
          const onSale = perfsOf(s.id).filter((p) => p.status === "on_sale");
          return {
            ...s,
            next_date: onSale[0]?.starts_at ?? null,
            nearest_date: perfsOf(s.id).find((p) => p.status !== "cancelled" && new Date(p.starts_at).getTime() > Date.now())?.starts_at ?? null,
            price_from: onSale.length ? Math.min(...onSale.map((p) => p.min_price ?? 0)) : null,
          };
        }),
    ),
  getStories: () => wait({ configured: false, items: [] }),
  getShow: (id) => {
    const s = shows.find((x) => x.id === id && x.is_active);
    return s ? wait(withPerfs(s)) : Promise.reject(new Error("Спектакль не найден"));
  },
  purchase: {
    // В режиме без backend покупки нет: все методы честно сообщают, что сервис недоступен
    getHall: () => Promise.resolve(null),
    getSeats: () => Promise.reject(new Error("Покупка недоступна")),
    createOrder: () => Promise.reject(new Error("Покупка недоступна")),
    quotePromo: () => Promise.reject(new Error("Промокоды недоступны")),
    getOrder: () => Promise.reject(new Error("Покупка недоступна")),
    cancelOrder: () => Promise.resolve(),
  },
  getPublicConfig: () => wait({ support: {}, privacy_url: null, terms_url: null }),
  authTelegram: () => wait({ telegram_id: 111111, first_name: "Демо", username: "demo", is_admin: true }),
  admin: {
    getShows: () => wait(shows.map(withPerfs)),
    createShow: (data) => {
      const show: Show = { ...data, id: nextId++ };
      shows = [...shows, show];
      return wait(show);
    },
    updateShow: (id, data) => {
      shows = shows.map((s) => (s.id === id ? { ...data, id } : s));
      return wait(shows.find((s) => s.id === id)!);
    },
    addPerformance: (showId, data) => {
      const perf: Performance = { ...data, id: nextId++, show_id: showId };
      performances = [...performances, perf];
      return wait(perf);
    },
    updatePerformance: (id, data) => {
      performances = performances.map((p) => (p.id === id ? { ...p, ...data } : p));
      return wait(performances.find((p) => p.id === id)!);
    },
    deletePerformance: (id) => {
      performances = performances.filter((p) => p.id !== id);
      return wait({ ok: true });
    },
    stories: {
      list: () => Promise.resolve([]),
      create: () => Promise.reject(new ApiError(404, "Not Found")),
      update: () => Promise.reject(new ApiError(404, "Not Found")),
      remove: () => Promise.reject(new ApiError(404, "Not Found")),
      reorder: () => Promise.reject(new ApiError(404, "Not Found")),
    },
    uploadMedia: () => Promise.reject(new ApiError(404, "Not Found")),
    optimizeVideo: () => Promise.reject(new ApiError(404, "Not Found")),
    duplicateShow: () => Promise.reject(new ApiError(404, "Not Found")),
    getPromos: () => Promise.resolve([]),
    savePromo: () => Promise.reject(new ApiError(404, "Not Found")),
    deletePromo: () => Promise.reject(new ApiError(404, "Not Found")),
    publications: {
      config: () => Promise.resolve({ channel_configured: false, bot_configured: false, link_configured: false, dry_run: false, button_text: "Купить билет" }),
      draft: () => Promise.reject(new ApiError(404, "Not Found")),
      publish: () => Promise.reject(new ApiError(404, "Not Found")),
      normalize: () => Promise.reject(new ApiError(404, "Not Found")),
      drafts: {
        list: () => Promise.resolve([]),
        save: () => Promise.reject(new ApiError(404, "Not Found")),
        remove: () => Promise.reject(new ApiError(404, "Not Found")),
      },
    },
  },
};
