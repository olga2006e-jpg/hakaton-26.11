import { haptic } from "../../telegram/webapp";
import { useBack } from "../Layout/BackContext";
import Icon from "../ui/Icon";
import styles from "./BackButton.module.css";

/**
 * Видимая кнопка «Назад». Один экземпляр в Layout — на всех экранах она стоит
 * в одном месте и работает одинаково (см. BackContext). На афише неактивна.
 */
export default function BackButton() {
  const { canGoBack, goBack } = useBack();
  return (
    <div className={styles.bar}>
      <button
        type="button"
        className={styles.back}
        disabled={!canGoBack}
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
