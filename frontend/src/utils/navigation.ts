/**
 * Карта «родителей» экранов. Именно сюда ведёт «Назад», если нельзя безопасно
 * вернуться по истории (deep link, перезагрузка, пришли с вкладки).
 *   /payment/:id → /booking/:id → /show/:id → /
 *   /admin, неизвестные адреса → /
 * Корневые экраны (афиша и вкладки нижней панели /about, /tickets) родителя не имеют: «Назад» там скрыта,
 * чтобы не зациклиться и не выйти из приложения.
 */
const ROOTS = ["about", "tickets"];

export function parentOf(pathname: string): string | null {
  const [, section, id] = pathname.split("/"); // "/booking/5" → ["", "booking", "5"]
  if (!section || ROOTS.includes(section)) return null;
  if (section === "payment" && id) return `/booking/${id}`;
  if (section === "booking" && id) return `/show/${id}`;
  return "/";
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
