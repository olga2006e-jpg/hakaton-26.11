import { haptic } from "../../telegram/webapp";
import styles from "./ui.module.css";

export interface ChipOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

interface Props<T extends string> {
  options: ChipOption<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string; // подпись для скринридеров
}

/** Горизонтальный ряд «таблеток» с одиночным выбором (фильтры, даты) */
export default function Chips<T extends string>({ options, value, onChange, label }: Props<T>) {
  return (
    <div className={styles.chips} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={o.value === value}
          disabled={o.disabled}
          className={`${styles.chip} ${o.value === value ? styles.chipActive : ""}`}
          onClick={() => {
            haptic.selection();
            onChange(o.value);
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
