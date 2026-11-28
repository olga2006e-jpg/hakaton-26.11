import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { currentIndex, parentOf, previousLocation, rememberLocation } from "../../utils/navigation";

/*
 * Единая логика «Назад» для всего приложения. Ею пользуются и видимая кнопка
 * в интерфейсе, и системная BackButton Telegram — поэтому поведение одинаковое.
 *
 * 1) Если экран зарегистрировал свой обработчик (useBackOverride) — вызываем его.
 *    Так «Назад» работает внутри экранов без собственного адреса: форма в кабинете, подтверждение оплаты.
 * 2) Иначе возвращаемся к родителю экрана: по истории, если там действительно родитель
 *    (скролл и состояние сохраняются), либо прямым переходом на родителя (deep link, перезагрузка).
 * 3) На афише идти некуда — canGoBack = false.
 */

interface BackApi {
  canGoBack: boolean;
  goBack: () => void;
  /** Параметр «override»: пока true, «Назад» делает именно это, а не переход по маршруту */
  setOverride: (fn: (() => void) | null) => void;
}

const BackContext = createContext<BackApi | null>(null);

const DEBOUNCE_MS = 350; // защита от двойного срабатывания (клик + событие Telegram)

export function BackProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const navType = useNavigationType();
  const navigate = useNavigate();
  const overrideRef = useRef<(() => void) | null>(null);
  // Когда, на каком экране и в каком режиме (обычный/override) «Назад» сработало в последний раз
  const lastFire = useRef({ at: 0, path: "", override: false });

  // Запоминаем шаги истории до отрисовки дочерних эффектов
  useEffect(() => {
    rememberLocation(pathname, navType);
  }, [pathname, navType]);

  const parent = parentOf(pathname);

  const goBack = useCallback(() => {
    // Берём адрес прямо из браузера, а не из замыкания: сразу после перехода React мог ещё не обновить обработчик
    const here = window.location.pathname;
    const target = parentOf(here);
    // Дубль = то же «Назад» с того же экрана за доли секунды (клик + событие Telegram, двойной тап).
    // Следующий шаг назад уже с нового экрана (или после override) — не дубль, его пропускаем.
    const now = Date.now();
    const hasOverride = overrideRef.current !== null;
    const last = lastFire.current;
    if (now - last.at < DEBOUNCE_MS && last.path === here && last.override === hasOverride) return;
    lastFire.current = { at: now, path: here, override: hasOverride };

    if (overrideRef.current) {
      overrideRef.current();
      return;
    }
    if (target === null) return; // афиша: некуда возвращаться
    if (currentIndex() > 0 && previousLocation() === target) navigate(-1);
    else navigate(target, { replace: true });
  }, [navigate]);

  const setOverride = useCallback((fn: (() => void) | null) => {
    overrideRef.current = fn;
    lastFire.current.at = 0; // новое состояние экрана — предыдущее нажатие уже не может быть дублем
  }, []);

  const value = useMemo<BackApi>(
    () => ({ canGoBack: parent !== null, goBack, setOverride }),
    [parent, goBack, setOverride],
  );
  return <BackContext.Provider value={value}>{children}</BackContext.Provider>;
}

export function useBack(): Pick<BackApi, "canGoBack" | "goBack"> {
  const ctx = useContext(BackContext);
  if (!ctx) throw new Error("useBack нужно вызывать внутри <BackProvider>");
  return ctx;
}

/**
 * Экран без своего адреса сообщает, что «Назад» должно делать другое действие.
 * Передайте null, чтобы вернуть обычное поведение. Хук надо вызывать ДО ранних return.
 */
export function useBackOverride(handler: (() => void) | null): void {
  const ctx = useContext(BackContext);
  const ref = useRef(handler);
  ref.current = handler;
  const active = handler !== null;
  const setOverride = ctx?.setOverride;
  useEffect(() => {
    if (!setOverride || !active) return;
    setOverride(() => ref.current?.());
    return () => setOverride(null);
  }, [setOverride, active]);
}
