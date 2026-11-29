import { useEffect, useRef, useState } from "react";
import { Outlet, useLocation, useNavigationType } from "react-router-dom";
import { restoreScroll, scrollToTop, trackScroll } from "../../utils/navigation";
import { backButton, mainButton } from "../../telegram/webapp";
import BackButton from "../BackButton/BackButton";
import { BackProvider, useBack } from "./BackContext";
import styles from "./Layout.module.css";

export default function Layout() {
  return (
    <BackProvider>
      <Shell />
    </BackProvider>
  );
}

function Shell() {
  const { pathname } = useLocation();
  const { canGoBack, goBack } = useBack();
  // Экран выбора мест не прокручивается: он занимает ровно видимую высоту (var(--viewport-h) = стабильная высота Telegram),
  // а схема забирает остаток. Высоту MainButton мы НЕ вычитаем: Telegram уже сам уменьшает область приложения.
  const fixed = pathname.startsWith("/booking") || pathname === "/";

  // Системная кнопка «Назад» Telegram и видимая кнопка вызывают один и тот же goBack.
  // Обработчик регистрируем один раз (через ref), а показываем/скрываем по canGoBack:
  // так события не дублируются при смене экрана.
  const goBackRef = useRef(goBack);
  goBackRef.current = goBack;
  useEffect(() => {
    if (!canGoBack) return;
    const onNativeBack = () => goBackRef.current();
    backButton.show(onNativeBack);
    return () => backButton.hide(onNativeBack);
  }, [canGoBack]);

  // Основные действия — фирменные HTML-кнопки приложения; нативную MainButton Telegram (синяя, скруглённая) не показываем,
  // чтобы не было дублей. Прячем при запуске на случай, если клиент оставил её с прошлого экрана.
  useEffect(() => {
    mainButton.hide();
  }, []);

  // Новый экран открываем с начала, а при возврате «назад» восстанавливаем прежнюю прокрутку (список афиши не «улетает» наверх)
  const { key } = useLocation();
  const navType = useNavigationType();
  useEffect(() => {
    if (navType === "POP") restoreScroll(key);
    else scrollToTop(0);
    return trackScroll(key);
  }, [key, navType]);

  // Невысокое окно (компактный режим Telegram): по реальной высоте области прокрутки, с гистерезисом; экраны подстраивают отступы по [data-compact]
  const mainRef = useRef<HTMLElement>(null);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    const read = () => setCompact((cur) => (cur ? el.clientHeight < 670 : el.clientHeight < 640));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div className={`${styles.app} ${fixed ? styles.appFixed : ""}`} data-compact={compact ? "true" : "false"}>
      <BackButton />
      <main className={styles.main} ref={mainRef} data-scroller>
        <Outlet /> {/* сюда react-router подставляет текущую страницу */}
      </main>
    </div>
  );
}
