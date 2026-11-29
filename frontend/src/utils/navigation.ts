/**
 * Логическая иерархия экранов (используется, только если реальной истории внутри приложения нет — deep link, перезагрузка):
 *   Истории (/) → Афиша (/catalogue) → Спектакль (/show/:id) → Выбор мест (/booking/:id) → оплата в Telegram.
 *   /about, /tickets, /admin и неизвестные адреса → Афиша.
 * Корневой экран один — Истории (/): родителя нет, «Назад» там скрыта, чтобы не зациклиться.
 */
export function parentOf(pathname: string): string | null {
  const [, section, id] = pathname.split("/"); // "/booking/5" → ["", "booking", "5"]
  if (!section) return null;
  if (section === "catalogue") return "/";
  if (section === "booking" && id) return `/show/${id}`;
  return "/catalogue";
}

/**
 * Какие адреса мы сами открывали на каждом шаге истории (индекс = history.state.idx
 * из react-router). По нему видно, что именно находится «за спиной»: вернуться
 * через history.back() можно, только если там родитель текущего экрана.
 * После перезагрузки массив пуст — тогда идём прямо к родителю.
 */
const visited: string[] = [];

export function rememberLocation(pathname: string, navType: "PUSH" | "POP" | "REPLACE"): void {
  const idx = currentIndex();
  if (navType === "PUSH") visited.length = idx; // «вперёд» по истории больше недоступно
  visited[idx] = pathname;
}

export function currentIndex(): number {
  return (window.history.state as { idx?: number } | null)?.idx ?? 0;
}

/** Путь предыдущего шага истории, если мы его знаем (и он внутри приложения) */
export function previousLocation(): string | undefined {
  const idx = currentIndex();
  return idx > 0 ? visited[idx - 1] : undefined;
}

// ---------- Прокрутка по шагам истории ----------
// Позицию фиксируем в момент действия пользователя (касание/клик/«Назад»), ДО смены экрана. Запись «при каждой прокрутке» или
// «при уходе» не годится: новый экран короче, браузер уже сбросил прокрутку, и в память попадает 0.
/** Прокручиваемый контейнер каркаса (Layout: <main data-scroller>); запасной вариант — окно */
export const scroller = (): HTMLElement | null => document.querySelector<HTMLElement>("[data-scroller]");
const scrollTopNow = () => scroller()?.scrollTop ?? window.scrollY;
export function scrollToTop(y = 0): void {
  const el = scroller();
  if (el) el.scrollTop = y;
  else window.scrollTo(0, y);
}

const scrolls = new Map<string, number>();
const MAX_SCROLLS = 50;
let currentKey = "";
export function saveScrollNow(): void {
  if (!currentKey) return;
  if (scrolls.size >= MAX_SCROLLS && !scrolls.has(currentKey)) scrolls.delete(scrolls.keys().next().value as string);
  scrolls.set(currentKey, scrollTopNow());
}
export function trackScroll(key: string): () => void {
  currentKey = key;
  const on = () => saveScrollNow();
  document.addEventListener("click", on, true);
  document.addEventListener("pointerup", on, true);
  window.addEventListener("pagehide", on);
  return () => {
    document.removeEventListener("click", on, true);
    document.removeEventListener("pointerup", on, true);
    window.removeEventListener("pagehide", on);
  };
}
/** Список мог ещё не догрузиться: пробуем до ~1 с, пока страница не станет достаточно высокой */
export function restoreScroll(key: string): void {
  const y = scrolls.get(key) ?? 0;
  let tries = 0;
  const step = () => {
    scrollToTop(y);
    if (Math.abs(scrollTopNow() - y) > 2 && tries++ < 20) window.setTimeout(step, 50);
  };
  requestAnimationFrame(step);
}
