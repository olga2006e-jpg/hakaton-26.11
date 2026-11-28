import { config } from "../../config";
import Button from "../ui/Button";
import styles from "./BrandLoader.module.css";

interface Props {
  /** Ошибка начальной загрузки: показываем сообщение и повтор вместо бесконечной крутилки */
  error?: Error | null;
  onRetry?: () => void;
}

/**
 * Экран запуска приложения: логотип бренда (светлый/тёмный вариант) и индикатор. Показывается только пока идёт реальная
 * первая загрузка данных — без искусственных задержек. Файлы логотипа задаются VITE_BRAND_LOGO_LIGHT / _DARK;
 * по умолчанию это нейтральные заглушки (утверждённый логотип добавляется в public/brand/ без правок кода).
 * Собственный экран запуска Telegram настраивается отдельно в BotFather.
 */
export default function BrandLoader({ error, onRetry }: Props) {
  return (
    <div className={`${styles.screen} ${error ? styles.screenError : ""}`} role={error ? "alert" : "status"} aria-live="polite" aria-busy={!error} data-testid="brand-loader">
      <div className={styles.logo}>
        {/* Размеры заданы заранее (пропорции официального знака 2048×416): экран не «прыгает» при загрузке картинки */}
        <img className={`${styles.img} ${styles.light} ${error ? "" : styles.pulse}`} src={config.brandLogoLight} width={2048} height={416} alt="Покровка.Театр" decoding="async" />
        <img className={`${styles.img} ${styles.dark} ${error ? "" : styles.pulse}`} src={config.brandLogoDark} width={2048} height={416} alt="Покровка.Театр" decoding="async" />
      </div>
      {error ? (
        <>
          <p className={styles.text}>Не удалось загрузить афишу. Проверьте соединение.</p>
          <Button onClick={onRetry}>Повторить</Button>
        </>
      ) : null}
    </div>
  );
}
