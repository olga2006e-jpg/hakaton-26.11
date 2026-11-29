import type { ReactNode } from "react";
import FitTitle from "./FitTitle";
import styles from "./ui.module.css";

interface Props {
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode; // кнопка справа
  /** Заголовок и кнопка всегда в одной строке (кабинет) */
  oneRow?: boolean;
}

/** Заголовок экрана. Кнопка «Назад» живёт в Layout (BackButton) и одинакова на всех экранах. */
export default function PageHeader({ title, subtitle, action, oneRow }: Props) {
  return (
    <header className={styles.pageHeader}>
      <div className={`${styles.pageHeaderRow} ${oneRow ? styles.pageHeaderOneRow : ""}`}>
        <FitTitle as="h1" className={styles.pageTitle} max={14}>
          {title}
        </FitTitle>
        {action}
      </div>
      {subtitle && <p className={styles.pageSubtitle}>{subtitle}</p>}
    </header>
  );
}
