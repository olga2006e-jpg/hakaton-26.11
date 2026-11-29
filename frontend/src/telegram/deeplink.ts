import { getStartParam } from "./webapp";

/**
 * Переводим startapp-параметр в маршрут приложения:
 *   show_42 → /show/42     (страница спектакля — основной сценарий из поста)
 *   book_42 → /booking/42  (сразу выбор билетов — для кнопки «Купить» в посте)
 *   book_42_7 → /booking/42?perf=7 (конкретный сеанс — для кнопки «Купить билет» в посте о сеансе; компактный запуск)
 *   book_42_7_full → тот же маршрут, но ссылка без mode=compact: окно обычное, приложение раскрывается
 *   admin   → /admin       (личный кабинет сотрудника)
 *   пусто   → null         (остаёмся на Афише)
 */
export function routeFromStartParam(param: string): string | null {
  if (param === "admin") return "/admin";
  const match = /^(show|book)_(\d+)(?:_(\d+))?(?:_full)?$/.exec(param); // слово_число[_число][_full]
  if (!match) return null;
  const [, kind, id, perf] = match;
  if (kind === "show") return perf ? null : `/show/${id}`;
  return perf ? `/booking/${id}?perf=${perf}` : `/booking/${id}`;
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
