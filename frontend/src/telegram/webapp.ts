// Тонкая типизированная обёртка над window.Telegram.WebApp.
// Скрипт telegram-web-app.js подключён в index.html и создаёт этот объект.
// ВАЖНО: объект существует и в обычном браузере, поэтому «мы внутри Telegram»
// проверяем по platform (вне Telegram она равна "unknown").

export interface TgUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

type HapticImpact = "light" | "medium" | "heavy" | "rigid" | "soft";
type HapticNotify = "error" | "success" | "warning";

interface TgBackButton {
  show(): void;
  hide(): void;
  onClick(cb: () => void): void;
  offClick(cb: () => void): void;
}

interface TgMainButton {
  setParams(params: { text?: string; is_visible?: boolean; is_active?: boolean; is_progress_visible?: boolean }): void;
  show(): void;
  hide(): void;
  onClick(cb: () => void): void;
  offClick(cb: () => void): void;
}

export interface TgWebApp {
  initData: string;
  initDataUnsafe: { start_param?: string; user?: TgUser };
  version: string;
  platform: string;
  colorScheme: "light" | "dark";
  ready(): void;
  expand(): void;
  /** Видимая высота окна мини-приложения и её «стабильное» значение (не меняется во время перетаскивания окна) */
  viewportHeight?: number;
  viewportStableHeight?: number;
  isVersionAtLeast(version: string): boolean;
  setHeaderColor(color: string): void;
  setBackgroundColor(color: string): void;
  setBottomBarColor?(color: string): void;
  disableVerticalSwipes?(): void;
  openLink(url: string, options?: { try_instant_view?: boolean }): void;
  openTelegramLink(url: string): void;
  openInvoice?(url: string, callback?: (status: string) => void): void;
  showConfirm?(message: string, callback?: (ok: boolean) => void): void;
  onEvent(event: string, cb: () => void): void;
  offEvent(event: string, cb: () => void): void;
  BackButton: TgBackButton;
  MainButton?: TgMainButton;
  HapticFeedback?: {
    impactOccurred(style: HapticImpact): void;
    selectionChanged(): void;
    notificationOccurred(type: HapticNotify): void;
  };
}

// «declare global» расширяет тип window, чтобы TypeScript знал про Telegram
declare global {
  interface Window {
    Telegram?: { WebApp?: TgWebApp };
  }
}

export function getWebApp(): TgWebApp | undefined {
  return window.Telegram?.WebApp;
}

/** true, если приложение открыто внутри клиента Telegram */
export function isInTelegram(): boolean {
  const tg = getWebApp();
  return !!tg && tg.platform !== "unknown";
}

function supports(version: string): boolean {
  const tg = getWebApp();
  return !!tg && isInTelegram() && tg.isVersionAtLeast(version);
}

/** Строка initData — её проверяет backend (подпись бота). Вне Telegram пустая. */
export function getInitData(): string {
  return getWebApp()?.initData ?? "";
}

export function getTelegramUser(): TgUser | undefined {
  return getWebApp()?.initDataUnsafe?.user;
}

/**
 * Параметр запуска из ссылки t.me/BOT/app?startapp=show_42.
 * В браузере для тестов можно открыть http://localhost:5173/?startapp=show_42
 */
export function getStartParam(): string {
  const fromTelegram = getWebApp()?.initDataUnsafe?.start_param;
  const query = new URLSearchParams(window.location.search);
  return fromTelegram || query.get("tgWebAppStartParam") || query.get("startapp") || "";
}

/** Красим шапку и фон Telegram в цвет фона приложения, чтобы не было «шва» */
export function syncTelegramColors(): void {
  const tg = getWebApp();
  if (!tg || !supports("6.1")) return;
  const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  if (!/^#[0-9a-f]{6}$/i.test(bg)) return; // Telegram принимает только #RRGGBB
  try {
    tg.setHeaderColor(bg);
    tg.setBackgroundColor(bg);
    if (supports("7.10")) tg.setBottomBarColor?.(bg);
  } catch {
    /* старые клиенты могут не уметь — это не критично */
  }
}

/** Применяем светлую/тёмную тему Telegram к нашим CSS-переменным */
export function applyTheme(): void {
  const scheme = getWebApp()?.colorScheme;
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const theme = isInTelegram() ? scheme ?? "light" : prefersDark ? "dark" : "light";
  document.documentElement.dataset.theme = theme; // → <html data-theme="dark">
  syncTelegramColors();
}

/**
 * Компактный запуск: ссылка на покупку book_… БЕЗ суффикса _full (её собирает кабинет с &mode=compact; такие ссылки уже опубликованы).
 * Ссылка book_…_full собрана с выключенным «Компактным режимом»: окно обычное, приложение раскрывается как всегда.
 * Telegram не сообщает приложению параметр mode, поэтому режим продублирован в start_param.
 * Все остальные входы (афиша, show_…, admin) компактными не считаются.
 */
export function isCompactLaunch(): boolean {
  const p = getStartParam();
  return p.startsWith("book_") && !p.endsWith("_full");
}

/**
 * Высота каркаса приложения = ВИДИМАЯ высота окна Telegram (стабильное значение). В компактном режиме высота документа/окна браузера
 * может превышать видимую часть, поэтому верх каркаса ограничиваем этой высотой, а прокручиваем внутренний контейнер.
 * Если Telegram не сообщил высоту (обычный браузер) — остаётся запасное значение из CSS (var(--tg-viewport-stable-height, 100dvh)).
 */
export function syncViewport(): void {
  const tg = getWebApp();
  const h = tg?.viewportStableHeight || tg?.viewportHeight;
  if (h && h > 0) document.documentElement.style.setProperty("--viewport-h", `${Math.round(h)}px`);
}

/** Вызываем один раз при старте приложения */
export function initTelegram(): void {
  const tg = getWebApp();
  applyTheme();
  watchSystemTheme();
  if (!tg) return;
  syncViewport();
  tg.onEvent("viewportChanged", syncViewport);
  tg.ready(); // сообщаем Telegram, что интерфейс готов (убирает лоадер)
  // Основной запуск раскрываем на всю высоту; вход по ссылке на покупку остаётся компактным (пользователь может раскрыть сам)
  if (!isCompactLaunch()) tg.expand();
  if (supports("7.7")) tg.disableVerticalSwipes?.(); // свайп вниз не закрывает приложение при скролле
  tg.onEvent("themeChanged", applyTheme);
}

/** В обычном браузере следим за системной темой; внутри Telegram источник — Telegram.WebApp.colorScheme и событие themeChanged */
export function watchSystemTheme(): void {
  const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
  mq?.addEventListener?.("change", applyTheme);
}

/** Открыть внешнюю ссылку (например, билетную систему). Не iframe! */
export function openExternalLink(url: string): void {
  const tg = getWebApp();
  if (tg && isInTelegram()) tg.openLink(url, { try_instant_view: false });
  else window.open(url, "_blank", "noopener,noreferrer");
}

/** Открыть ссылку t.me внутри Telegram (канал, «поделиться») */
export function openTelegramLink(url: string): void {
  const tg = getWebApp();
  if (tg && isInTelegram()) tg.openTelegramLink(url);
  else window.open(url, "_blank", "noopener,noreferrer");
}

/** Подтверждение: нативный диалог Telegram или window.confirm в браузере */
export function confirmAction(message: string): Promise<boolean> {
  const tg = getWebApp();
  if (tg?.showConfirm && supports("6.2")) {
    return new Promise((resolve) => tg.showConfirm!(message, (ok) => resolve(ok)));
  }
  return Promise.resolve(window.confirm(message));
}

/** Тактильный отклик (вибрация) — делает интерфейс «нативным» */
export const haptic = {
  impact(style: HapticImpact = "light") {
    if (supports("6.1")) getWebApp()?.HapticFeedback?.impactOccurred(style);
  },
  selection() {
    if (supports("6.1")) getWebApp()?.HapticFeedback?.selectionChanged();
  },
  notify(type: HapticNotify) {
    if (supports("6.1")) getWebApp()?.HapticFeedback?.notificationOccurred(type);
  },
};

/** Системная кнопка «Назад» в шапке Telegram */
export const backButton = {
  available: () => supports("6.1"),
  show(onClick: () => void) {
    const tg = getWebApp();
    if (!tg || !supports("6.1")) return;
    tg.BackButton.onClick(onClick);
    tg.BackButton.show();
  },
  hide(onClick?: () => void) {
    const tg = getWebApp();
    if (!tg || !supports("6.1")) return;
    if (onClick) tg.BackButton.offClick(onClick);
    tg.BackButton.hide();
  },
};

/**
 * Нативная главная кнопка Telegram (MainButton) — основное действие экрана.
 * Возвращает false, если её нет (обычный браузер, старый клиент): тогда экран рисует свою кнопку.
 * Сама по себе кнопка ничего не оплачивает: по нажатию вызывается переданная функция.
 */
export const mainButton = {
  available: () => supports("6.0") && !!getWebApp()?.MainButton,
  /** Показать кнопку и повесить обработчик (ровно один) */
  show(onClick: () => void): boolean {
    const mb = getWebApp()?.MainButton;
    if (!mb || !supports("6.0")) return false;
    mb.onClick(onClick);
    mb.show();
    return true;
  },
  /** Текст и состояние: active=false — серая, progress=true — крутится индикатор (идёт запрос/оплата) */
  set(state: { text: string; active: boolean; progress: boolean }) {
    const mb = getWebApp()?.MainButton;
    if (!mb || !supports("6.0")) return;
    mb.setParams({ text: state.text.toUpperCase(), is_active: state.active, is_progress_visible: state.progress });
  },
  hide(onClick?: () => void) {
    const mb = getWebApp()?.MainButton;
    if (!mb || !supports("6.0")) return;
    if (onClick) mb.offClick(onClick);
    mb.setParams({ is_progress_visible: false });
    mb.hide();
  },
};

export type InvoiceResult = "paid" | "cancelled" | "failed" | "pending";

/** Платёжная ссылка Telegram — только https://t.me/$… или https://t.me/invoice/… (это то, что возвращает createInvoiceLink) */
export function isInvoiceUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && u.hostname === "t.me" && /^\/(\$[\w-]+|invoice\/[\w-]+)\/?$/.test(u.pathname);
  } catch {
    return false;
  }
}

/** Платежи через openInvoice поддерживает Bot API 6.1+ и только внутри клиента Telegram */
export function invoicesSupported(): boolean {
  return supports("6.1") && typeof getWebApp()?.openInvoice === "function";
}

/**
 * Открывает нативное окно оплаты Telegram для invoice-ссылки от нашего backend.
 * Итог приходит и в callback, и в событие invoiceClosed — берём первый, второй игнорируем.
 * ВАЖНО: "paid" — лишь сообщение клиента. Выдавать билет можно только после проверки заказа на сервере.
 * Обычные ссылки (в том числе ссылки на сайты продаж) сюда не передаются: это проверяется.
 */
export function openInvoice(url: string): Promise<InvoiceResult> {
  const tg = getWebApp();
  if (!isInvoiceUrl(url)) return Promise.reject(new Error("invalid-invoice-url"));
  if (!tg || !invoicesSupported()) return Promise.reject(new Error("invoice-unsupported"));
  return new Promise<InvoiceResult>((resolve) => {
    let done = false;
    const finish = (status: string) => {
      if (done) return;
      done = true;
      tg.offEvent("invoiceClosed", onClosed as never);
      resolve(status === "paid" || status === "cancelled" || status === "pending" ? status : "failed");
    };
    const onClosed = (e?: { url?: string; status?: string }) => {
      if (!e || e.url === url) finish(e?.status ?? "failed");
    };
    tg.onEvent("invoiceClosed", onClosed as never);
    tg.openInvoice!(url, finish);
  });
}
