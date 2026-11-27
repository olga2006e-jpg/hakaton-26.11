import { getStartParam } from "./webapp";

/**
 * Переводим startapp-параметр в маршрут приложения:
 *   show_42 → /show/42     (страница спектакля — основной сценарий из поста)
 *   book_42 → /booking/42  (сразу выбор билетов — для кнопки «Купить» в посте)
 *   admin   → /admin       (личный кабинет сотрудника)
 *   пусто   → null         (остаёмся на Афише)
 */
export function routeFromStartParam(param: string): string | null {
  if (param === "admin") return "/admin";
  const match = /^(show|book)_(\d+)$/.exec(param); // регулярка: слово_число
  if (!match) return null;
  const [, kind, id] = match;
  return kind === "show" ? `/show/${id}` : `/booking/${id}`;
}

/**
 * Вызываем ДО первого рендера, чтобы не мигала Афиша.
 * При перезагрузке страницы не прыгаем снова — зритель мог уйти дальше.
 */
export function applyDeepLink(): void {
  const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  if (nav?.type === "reload") return;

  const target = routeFromStartParam(getStartParam());
  if (target && window.location.pathname === "/") {
    // hash оставляем: в нём Telegram передаёт служебные tgWebApp-параметры
    window.history.replaceState(null, "", target + window.location.hash);
  }
}
