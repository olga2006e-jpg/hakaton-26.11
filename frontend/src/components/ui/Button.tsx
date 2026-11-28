import type { ButtonHTMLAttributes, ReactNode } from "react";
import { haptic } from "../../telegram/webapp";
import styles from "./ui.module.css";

// Props расширяет стандартные атрибуты <button>: onClick, disabled, type и т.д.
interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "light";
  size?: "md" | "sm";
  block?: boolean; // на всю ширину
  loading?: boolean;
  /** Подпись рядом с индикатором на время загрузки (кнопка не меняет размер: спиннер и текст в одной строке) */
  busyLabel?: string;
  /** Фиксированная высота: подпись не может «раздуть» кнопку при смене состояний */
  fixed?: boolean;
  children: ReactNode;
}

export default function Button({
  variant = "primary",
  size = "md",
  block = false,
  loading = false,
  busyLabel,
  fixed = false,
  className = "",
  children,
  onClick,
  disabled,
  ...rest
}: Props) {
  const classes = [styles.btn, styles[variant], styles[size], block ? styles.block : "", fixed ? styles.fixed : "", className]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      className={classes}
      disabled={disabled || loading}
      onClick={(e) => {
        haptic.impact("light");
        onClick?.(e);
      }}
      {...rest}
    >
      {loading ? (
        <>
          <span className={styles.spinner} aria-label="Загрузка" />
          {busyLabel && <span className={styles.busyLabel}>{busyLabel}</span>}
        </>
      ) : (
        children
      )}
    </button>
  );
}
