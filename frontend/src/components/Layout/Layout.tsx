import { useEffect, useRef } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { backButton } from "../../telegram/webapp";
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

  // Новый экран всегда открываем с начала
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className={styles.app}>
      <BackButton />
      <main className={styles.main}>
        <Outlet /> {/* сюда react-router подставляет текущую страницу */}
      </main>
    </div>
  );
}
