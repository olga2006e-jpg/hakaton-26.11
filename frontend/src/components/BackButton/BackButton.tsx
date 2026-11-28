import { backButton, haptic, isInTelegram } from "../../telegram/webapp";
import { useBack } from "../Layout/BackContext";
import Icon from "../ui/Icon";
import styles from "./BackButton.module.css";

/**
 * Запасная кнопка «Назад» ТОЛЬКО для обычного браузера (разработка и тесты).
 * Внутри Telegram вместо неё работает нативная BackButton клиента (см. Layout), поэтому здесь ничего не рисуем.
 * На корневых экранах (афиша, вкладки) кнопки нет вовсе.
 */
export default function BackButton() {
  const { canGoBack, goBack } = useBack();
  const native = isInTelegram() && backButton.available();
  if (!canGoBack || native) return null;
  return (
    <div className={styles.bar}>
      <button
        type="button"
        className={styles.back}
        onClick={() => {
          haptic.selection();
          goBack();
        }}
      >
        <Icon name="back" size={18} /> Назад
      </button>
    </div>
  );
}
