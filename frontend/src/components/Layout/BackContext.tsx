import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { currentIndex, parentOf, previousLocation, rememberLocation, saveScrollNow } from "../../utils/navigation";

/*
 * Единая логика «Назад» для всего приложения. Ею пользуются и видимая кнопка
 * в интерфейсе, и системная BackButton Telegram — поэтому поведение одинаковое.
 *
 * 1) Если экран зарегистрировал свой обработчик (useBackOverride) — вызываем его.
 *    Так «Назад» работает внутри экранов без собственного адреса: форма в кабинете, подтверждение оплаты.
 * 2) Иначе возвращаемся туда, откуда пользователь РЕАЛЬНО пришёл (история внутри приложения: сохраняются параметры,
 *    выбранный сеанс и прокрутка). Только если такой истории нет (deep link, перезагрузка) — идём к логическому родителю.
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
const BURST_MS = 150; // два «Назад» подряд быстрее этого — одно и то же событие, а не два шага (даже если адрес уже сменился)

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
  // Есть реальная история внутри приложения (пришли с другого нашего экрана) — «Назад» доступна и на корневом экране
  const hasHistory = currentIndex() > 0 && previousLocation() !== undefined;

  const goBack = useCallback(() => {
    // Берём адрес прямо из браузера, а не из замыкания: сразу после перехода React мог ещё не обновить обработчик
    const here = window.location.pathname;
    const target = parentOf(here);
    // Дубль = то же «Назад» с того же экрана за доли секунды (клик + событие Telegram, двойной тап).
    // Следующий шаг назад уже с нового экрана (или после override) — не дубль, его пропускаем.
    const now = Date.now();
    const hasOverride = overrideRef.current !== null;
    const last = lastFire.current;
    if (now - last.at < BURST_MS) return;
    if (now - last.at < DEBOUNCE_MS && last.path === here && last.override === hasOverride) return;
    lastFire.current = { at: now, path: here, override: hasOverride };

    if (overrideRef.current) {
      overrideRef.current();
      return;
    }
    saveScrollNow(); // запоминаем прокрутку экрана, который покидаем
    const hist = currentIndex() > 0 && previousLocation() !== undefined;
    if (hist) navigate(-1); // реальная история внутри приложения: возвращаемся туда, откуда пришли
    else if (target !== null) navigate(target, { replace: true }); // истории нет: логический родитель
    // корневой экран без истории: идти некуда (приложение не закрываем)
  }, [navigate]);

  const setOverride = useCallback((fn: (() => void) | null) => {
    overrideRef.current = fn;
    lastFire.current.at = 0; // новое состояние экрана — предыдущее нажатие уже не может быть дублем
  }, []);

  const value = useMemo<BackApi>(
    () => ({ canGoBack: parent !== null || hasHistory, goBack, setOverride }),
    [parent, hasHistory, goBack, setOverride],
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
