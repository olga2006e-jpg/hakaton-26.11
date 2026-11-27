import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useGoBack } from "../../hooks/useGoBack";
import { backButton } from "../../telegram/webapp";
import BottomNav from "../BottomNav/BottomNav";
import styles from "./Layout.module.css";

// Корневые экраны = вкладки нижней панели. На остальных показываем «Назад».
const TAB_ROOTS = ["/", "/about", "/news", "/tickets"];

/** Куда вести «назад», если истории нет (пришли по deep link) */
function parentOf(pathname: string): string {
  const [, section, id] = pathname.split("/"); // "/booking/5" → ["", "booking", "5"]
  if (section === "payment") return `/booking/${id}`;
  if (section === "booking") return `/show/${id}`;
  return "/";
}

export default function Layout() {
  const { pathname } = useLocation();
  const isRoot = TAB_ROOTS.includes(pathname);
  const goBack = useGoBack(parentOf(pathname));

  // Системная кнопка «Назад» Telegram: показываем на вложенных экранах
  useEffect(() => {
    if (isRoot) {
      backButton.hide();
      return;
    }
    backButton.show(goBack);
    return () => backButton.hide(goBack); // снимаем старый обработчик при смене экрана
  }, [isRoot, goBack]);

  // Новый экран всегда открываем с начала
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className={styles.app}>
      <main className={isRoot ? styles.withNav : styles.main}>
        <Outlet /> {/* сюда react-router подставляет текущую страницу */}
      </main>
      {isRoot && <BottomNav />}
    </div>
  );
}
