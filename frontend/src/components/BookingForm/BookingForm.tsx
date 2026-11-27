import { useMemo, useState } from "react";
import type { ShowWithPerformances } from "../../api/types";
import { haptic } from "../../telegram/webapp";
import { formatDayMonth, formatPrice, formatTime, formatWeekday, plural, sceneLabel } from "../../utils/format";
import { MAX_TICKETS, isBuyable, ticketCategories, type TicketCategory, upcoming } from "../../utils/shows";
import Button from "../ui/Button";
import Chips from "../ui/Chips";
import Icon from "../ui/Icon";
import styles from "./BookingForm.module.css";

export interface BookingChoice {
  perfId: number;
  categoryId: TicketCategory["id"];
  quantity: number;
}

interface Props {
  show: ShowWithPerformances;
  initialPerfId?: number;
  onSubmit: (choice: BookingChoice) => void;
}

/**
 * Упрощённый выбор билетов (без интерактивной схемы зала):
 * 1) дата и время → 2) категория мест → 3) количество → итог.
 * Конкретные кресла зритель выберет на странице билетной системы.
 */
export default function BookingForm({ show, initialPerfId, onSubmit }: Props) {
  const sessions = upcoming(show.performances).filter(isBuyable);

  const [perfId, setPerfId] = useState<number | undefined>(() =>
    sessions.some((p) => p.id === initialPerfId) ? initialPerfId! : sessions[0]?.id,
  );
  const perf = sessions.find((p) => p.id === perfId) ?? sessions[0];

  // useMemo пересчитывает категории только при смене сеанса
  const categories = useMemo(() => (perf ? ticketCategories(perf) : []), [perf]);
  const [categoryId, setCategoryId] = useState<TicketCategory["id"]>(categories[0]?.id ?? "standard");
  const [quantity, setQuantity] = useState(1);

  // если у нового сеанса нет выбранной категории — берём первую
  const category = categories.find((c) => c.id === categoryId) ?? categories[0];
  const total = category ? category.price * quantity : 0;

  if (!perf || !category) {
    return <p className="muted">Сейчас нет сеансов в продаже.</p>;
  }

  const changeQty = (delta: number) => {
    haptic.selection();
    setQuantity((q) => Math.min(MAX_TICKETS, Math.max(1, q + delta)));
  };

  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault(); // не перезагружаем страницу
        onSubmit({ perfId: perf.id, categoryId: category.id, quantity });
      }}
    >
      {/* ---------- 1. Дата ---------- */}
      <fieldset className={styles.step}>
        <legend className={styles.legend}>
          <span className={styles.num}>1</span> Дата и время
        </legend>
        {sessions.length > 1 ? (
          <Chips
            label="Сеанс"
            value={String(perf.id)}
            onChange={(v) => setPerfId(Number(v))}
            options={sessions.map((p) => ({
              value: String(p.id),
              label: `${formatDayMonth(p.starts_at)} · ${formatWeekday(p.starts_at)} ${formatTime(p.starts_at)}`,
            }))}
          />
        ) : null}
        <p className={styles.sessionNote}>
          <Icon name="pin" size={16} /> {sceneLabel(perf.scene)}, начало в {formatTime(perf.starts_at)}
        </p>
      </fieldset>

      {/* ---------- 2. Категория ---------- */}
      <fieldset className={styles.step}>
        <legend className={styles.legend}>
          <span className={styles.num}>2</span> Места
        </legend>
        <div className={styles.categories}>
          {categories.map((c) => (
            <label key={c.id} className={`${styles.category} ${c.id === category.id ? styles.categoryActive : ""}`}>
              <input
                type="radio"
                name="category"
                value={c.id}
                checked={c.id === category.id}
                onChange={() => {
                  haptic.selection();
                  setCategoryId(c.id);
                }}
              />
              <span className={styles.categoryText}>
                <strong>{c.name}</strong>
                <span className="muted small">{c.hint}</span>
              </span>
              <span className={styles.categoryPrice}>{formatPrice(c.price)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {/* ---------- 3. Количество ---------- */}
      <fieldset className={styles.step}>
        <legend className={styles.legend}>
          <span className={styles.num}>3</span> Количество
        </legend>
        <div className={styles.qtyRow}>
          <span>
            {quantity} {plural(quantity, ["билет", "билета", "билетов"])}
          </span>
          <div className={styles.stepper}>
            <button type="button" onClick={() => changeQty(-1)} disabled={quantity <= 1} aria-label="Меньше">
              <Icon name="minus" size={18} />
            </button>
            <output aria-live="polite">{quantity}</output>
            <button type="button" onClick={() => changeQty(1)} disabled={quantity >= MAX_TICKETS} aria-label="Больше">
              <Icon name="plus" size={18} />
            </button>
          </div>
        </div>
        <p className="muted small">Не больше {MAX_TICKETS} билетов в одном заказе</p>
      </fieldset>

      {/* ---------- Итог ---------- */}
      <div className="sticky-cta">
        <div className={styles.total}>
          <span className="muted">
            {category.name}, {quantity} × {formatPrice(category.price)}
          </span>
          <strong>{formatPrice(total)}</strong>
        </div>
        <Button type="submit" block>
          Перейти к оплате
        </Button>
      </div>
    </form>
  );
}
