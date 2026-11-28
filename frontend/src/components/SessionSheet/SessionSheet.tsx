import { useEffect, useRef } from "react";
import type { Performance } from "../../api/types";
import { haptic } from "../../telegram/webapp";
import { formatDayMonth, formatPrice, formatTime, formatWeekday, sceneLabel } from "../../utils/format";
import { isExternalSale } from "../../utils/sales";
import styles from "./SessionSheet.module.css";

interface Props {
  title: string;
  sessions: Performance[];
  onPick: (perf: Performance) => void;
  onClose: () => void;
}

/**
 * Компактный выбор даты и времени: открывается по «Выбрать места», только если есть несколько сеансов в продаже.
 * Выбор сразу ведёт к схеме зала; идентификатор сеанса передаётся дальше в адресе (?perf=), ничего не угадывается.
 */
export default function SessionSheet({ title, sessions, onPick, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("button")?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [onClose]);

  return (
    <div className={styles.backdrop} onClick={onClose} data-testid="session-sheet-backdrop">
      <div ref={ref} className={styles.sheet} role="dialog" aria-modal="true" aria-label={`Выберите сеанс: ${title}`} onClick={(e) => e.stopPropagation()}>
        <div className={styles.grab} aria-hidden="true" />
        <ul className={styles.list} data-testid="session-sheet">
          {sessions.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className={styles.item}
                data-perf={p.id}
                onClick={() => {
                  haptic.selection();
                  onPick(p);
                }}
              >
                <span className={styles.date}>{formatDayMonth(p.starts_at)}</span>
                <span className={styles.info}>
                  <strong>
                    {formatWeekday(p.starts_at)}, {formatTime(p.starts_at)}
                  </strong>
                  <span>{sceneLabel(p.scene)}</span>
                </span>
                <span className={styles.price}>
                  {p.min_price != null ? `от ${formatPrice(p.min_price)}` : "В продаже"}
                  {isExternalSale(p) && <small className={styles.op}>у оператора</small>}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className={styles.close} onClick={onClose}>
          Отмена
        </button>
      </div>
    </div>
  );
}
