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
  setParams(params: { text?: string; is_visible?: boolean; is_active?: boolean }): void;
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
  isVersionAtLeast(version: string): boolean;
  setHeaderColor(color: string): void;
  setBackgroundColor(color: string): void;
  setBottomBarColor?(color: string): void;
  disableVerticalSwipes?(): void;
  openLink(url: string, options?: { try_instant_view?: boolean }): void;
  openTelegramLink(url: string): void;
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

/** Вызываем один раз при старте приложения */
export function initTelegram(): void {
  const tg = getWebApp();
  applyTheme();
  if (!tg) return;
  tg.ready(); // сообщаем Telegram, что интерфейс готов (убирает лоадер)
  tg.expand(); // раскрываем на всю высоту
  if (supports("7.7")) tg.disableVerticalSwipes?.(); // свайп вниз не закрывает приложение при скролле
  tg.onEvent("themeChanged", applyTheme);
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
 * Это НЕ платёж: по нажатию мы только вызываем переданную функцию (у нас — openLink на внешний сайт).
 */
export const mainButton = {
  available: () => supports("6.0") && !!getWebApp()?.MainButton,
  show(text: string, onClick: () => void): boolean {
    const mb = getWebApp()?.MainButton;
    if (!mb || !supports("6.0")) return false;
    mb.setParams({ text: text.toUpperCase(), is_visible: true, is_active: true });
    mb.onClick(onClick);
    return true;
  },
  hide(onClick?: () => void) {
    const mb = getWebApp()?.MainButton;
    if (!mb || !supports("6.0")) return;
    if (onClick) mb.offClick(onClick);
    mb.hide();
  },
};
