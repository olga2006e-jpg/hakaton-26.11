import type { ProductionCredit } from "../../api/types";
import Icon from "../../components/ui/Icon";
import styles from "./admin.module.css";

/** Постановочная группа: строки «должность — имя (пояснение)». Сохраняется на сервере и показывается на странице спектакля. */
export default function CreditsField({ value, onChange }: { value: ProductionCredit[]; onChange: (c: ProductionCredit[]) => void }) {
  const set = (i: number, patch: Partial<ProductionCredit>) => onChange(value.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  return (
    <div className={styles.media} data-testid="credits-field">
      <span className={styles.mediaLabel}>Должности и участники</span>
      {value.length === 0 && <div className={styles.mediaEmpty}>Пока никого — добавьте режиссёра, художника, композитора…</div>}
      <ul className={styles.creditRows}>
        {value.map((c, i) => (
          <li key={i} className={styles.creditRow} data-testid="credit-row">
            <label className={styles.field}>
              <span>Должность</span>
              <input value={c.role} maxLength={80} onChange={(e) => set(i, { role: e.target.value })} placeholder="Режиссёр-постановщик" data-testid="credit-role" />
            </label>
            <label className={styles.field}>
              <span>Имя</span>
              <input value={c.name} maxLength={120} onChange={(e) => set(i, { name: e.target.value })} data-testid="credit-name" />
            </label>
            <label className={styles.field}>
              <span>Пояснение (необязательно)</span>
              <input value={c.note ?? ""} maxLength={160} onChange={(e) => set(i, { note: e.target.value })} data-testid="credit-note" />
            </label>
            <button type="button" className={`${styles.tool} ${styles.danger}`} onClick={() => onChange(value.filter((_, j) => j !== i))} aria-label={`Убрать строку ${i + 1}`}>
              <Icon name="trash" size={16} /> Убрать
            </button>
          </li>
        ))}
      </ul>
      <div className={styles.mediaActions}>
        <button type="button" className={styles.tool} onClick={() => onChange([...value, { role: "", name: "", note: "" }])} data-testid="credit-add">
          <Icon name="plus" size={16} /> Добавить строку
        </button>
      </div>
    </div>
  );
}
