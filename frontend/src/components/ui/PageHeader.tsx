import type { ReactNode } from "react";
import { useGoBack } from "../../hooks/useGoBack";
import { backButton } from "../../telegram/webapp";
import Icon from "./Icon";
import styles from "./ui.module.css";

interface Props {
  title: string;
  subtitle?: ReactNode;
  back?: string | false; // куда вести «назад», если нет истории
  action?: ReactNode; // кнопка справа
}

/**
 * Заголовок экрана. Стрелку «назад» показываем ТОЛЬКО в браузере —
 * внутри Telegram для этого есть системная BackButton в шапке клиента.
 */
export default function PageHeader({ title, subtitle, back = false, action }: Props) {
  const goBack = useGoBack(back || "/");
  const showBack = back !== false && !backButton.available();

  return (
    <header className={styles.pageHeader}>
      {showBack && (
        <button className={styles.backLink} onClick={goBack}>
          <Icon name="back" size={18} /> Назад
        </button>
      )}
      <div className={styles.pageHeaderRow}>
        <h1 className={styles.pageTitle}>{title}</h1>
        {action}
      </div>
      {subtitle && <p className={styles.pageSubtitle}>{subtitle}</p>}
    </header>
  );
}
