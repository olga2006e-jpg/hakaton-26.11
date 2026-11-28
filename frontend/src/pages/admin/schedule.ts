// Даты и время сеансов в кабинете: администратор выбирает дату и время в календаре/часах, а не вводит ISO.
// Все сеансы театра — по московскому времени (Europe/Moscow, UTC+3, без перехода на летнее время), независимо от часового
// пояса телефона администратора.
const FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Moscow",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export interface Parts {
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
}

/** Момент (ISO с любым смещением) → дата и время на часах театра */
export function moscowParts(iso: string | Date): Parts {
  const m: Record<string, string> = {};
  for (const p of FMT.formatToParts(typeof iso === "string" ? new Date(iso) : iso)) m[p.type] = p.value;
  return { date: `${m.year}-${m.month}-${m.day}`, time: `${m.hour}:${m.minute}` };
}

export const moscowNow = (): Parts => moscowParts(new Date());

/** Дата и время «со стены театра» → ISO со смещением +03:00 (формат, который принимает backend) */
export const toMoscowIso = (p: Parts) => `${p.date}T${p.time}:00+03:00`;

export const samePartsKey = (p: Parts) => `${p.date} ${p.time}`;

/** Прошло ли время (сравнение строк YYYY-MM-DD HH:MM корректно, т.к. формат фиксированный) */
export const isPastParts = (p: Parts) => samePartsKey(p) < samePartsKey(moscowNow());

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export const isValidDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
export const isValidTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
