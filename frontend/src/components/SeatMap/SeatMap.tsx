import { Fragment } from "react";
import { seatCategories, seatLabel, SEATS_PER_ROW, type Seat } from "../../utils/seats";
import { formatPrice } from "../../utils/format";
import type { Performance } from "../../api/types";
import styles from "./SeatMap.module.css";

interface Props {
  perf: Pick<Performance, "min_price" | "max_price">;
  map: Seat[][];
  selected: Set<string>;
  onToggle: (seat: Seat) => void;
}

const HALF = SEATS_PER_ROW / 2;

/**
 * Демонстрационная схема зала (синтетическая, только фронтенд). Сцена сверху, ряды, места,
 * три состояния: свободно / занято / выбрано. Не бронирует места и не связана с билетной системой.
 */
export default function SeatMap({ perf, map, selected, onToggle }: Props) {
  const cats = seatCategories(perf);
  return (
    <div className={styles.wrap}>
      <ul className={styles.legend} aria-label="Условные обозначения">
        {cats.map((c) => (
          <li key={c.id}>
            <span className={`${styles.swatch} ${styles[c.id]}`} aria-hidden="true" />
            <span>
              {c.name} <strong>{formatPrice(c.price)}</strong>
            </span>
          </li>
        ))}
        <li>
          <span className={`${styles.swatch} ${styles.swTaken}`} aria-hidden="true">×</span> Занято
        </li>
        <li>
          <span className={`${styles.swatch} ${styles.swSelected}`} aria-hidden="true" /> Выбрано
        </li>
      </ul>

      <div className={styles.stage} aria-hidden="true">
        Сцена
      </div>

      <div className={styles.grid} role="group" aria-label="Демонстрационная схема зала">
        {map.map((row) => (
          <Fragment key={row[0].row}>
            <span className={styles.rowLabel} aria-hidden="true">
              {row[0].row}
            </span>
            {row.map((seat) => {
              const isSel = selected.has(seat.id);
              const state = !seat.available ? "занято" : isSel ? "выбрано" : "свободно";
              return (
                <Fragment key={seat.id}>
                  {seat.number === HALF + 1 && <span className={styles.aisle} aria-hidden="true" />}
                  <button
                    type="button"
                    className={`${styles.seat} ${styles[seat.category]} ${isSel ? styles.selected : ""} ${
                      !seat.available ? styles.taken : ""
                    }`}
                    disabled={!seat.available}
                    aria-pressed={seat.available ? isSel : undefined}
                    aria-label={`${seatLabel(seat)}, ${formatPrice(seat.price)}, ${state}`}
                    data-seat={seat.id}
                    data-state={isSel ? "selected" : seat.available ? "free" : "taken"}
                    onClick={() => onToggle(seat)}
                  >
                    {seat.available ? seat.number : "×"}
                  </button>
                </Fragment>
              );
            })}
            <span className={styles.rowLabel} aria-hidden="true">
              {row[0].row}
            </span>
          </Fragment>
        ))}
      </div>

    </div>
  );
}
