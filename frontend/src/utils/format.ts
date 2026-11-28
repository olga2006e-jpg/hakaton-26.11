// Форматирование дат и цен. Время сеансов всегда показываем по Москве,
// даже если зритель сейчас в другом часовом поясе.

const TZ = "Europe/Moscow";

function fmt(iso: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, ...options }).format(new Date(iso));
}

/** "04/12" — как в афише на сайте театра */
export const formatDayMonth = (iso: string) =>
  fmt(iso, { day: "2-digit", month: "2-digit" }).replace(".", "/");

/** "пт" */
export const formatWeekday = (iso: string) => fmt(iso, { weekday: "short" });

/** "19:30" */
export const formatTime = (iso: string) => fmt(iso, { hour: "2-digit", minute: "2-digit" });

/** "4 декабря" */
export const formatDayLong = (iso: string) => fmt(iso, { day: "numeric", month: "long" });

/** "4 декабря, пт, 19:30" */
export const formatDateTime = (iso: string) =>
  `${formatDayLong(iso)}, ${formatWeekday(iso)}, ${formatTime(iso)}`;

/** 3600 → "3 600 ₽" */
export function formatPrice(value: number): string {
  return `${new Intl.NumberFormat("ru-RU").format(value)} ₽`;
}

/** 165 → "2 ч 45 мин" */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} мин`;
  return m ? `${h} ч ${m} мин` : `${h} ч`;
}

/** plural(2, ["билет", "билета", "билетов"]) → "билета" */
export function plural(n: number, forms: [string, string, string]): string {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return forms[0];
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return forms[1];
  return forms[2];
}

export function sceneLabel(scene: string): string {
  if (scene === "main") return "Основная сцена";
  if (scene === "small") return "Малая сцена";
  return scene || "Основная сцена";
}

export const isPast = (iso: string) => new Date(iso).getTime() < Date.now();

/** «4 декабря, 19:30» — по московскому времени театра, независимо от часового пояса телефона (запятая, а не «в», как у Intl) */
export const formatLongDateTime = (iso: string) => {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: "Europe/Moscow" }).format(d);
  const time = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Moscow" }).format(d);
  return `${day}, ${time}`;
};
