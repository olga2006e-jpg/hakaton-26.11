import { haptic } from "../../telegram/webapp";
import Icon, { type IconName } from "../ui/Icon";
import styles from "./PaymentMethods.module.css";

export type PaymentMethodId = "card" | "sbp" | "sberpay" | "tpay";

// Способы оплаты — визуальные: сам платёж проходит в билетной системе.
const METHODS: { id: PaymentMethodId; name: string; hint: string; icon: IconName }[] = [
  { id: "card", name: "Банковская карта", hint: "Мир, Visa, Mastercard", icon: "card" },
  { id: "sbp", name: "СБП", hint: "Система быстрых платежей", icon: "bolt" },
  { id: "sberpay", name: "SberPay", hint: "Через приложение банка", icon: "wallet" },
  { id: "tpay", name: "T-Pay", hint: "Через приложение банка", icon: "wallet" },
];

interface Props {
  value: PaymentMethodId;
  onChange: (id: PaymentMethodId) => void;
}

export default function PaymentMethods({ value, onChange }: Props) {
  return (
    <div className={styles.grid} role="radiogroup" aria-label="Способ оплаты">
      {METHODS.map((m) => (
        <button
          key={m.id}
          type="button"
          role="radio"
          aria-checked={m.id === value}
          className={`${styles.method} ${m.id === value ? styles.active : ""}`}
          onClick={() => {
            haptic.selection();
            onChange(m.id);
          }}
        >
          <Icon name={m.icon} size={22} className={styles.icon} />
          <strong>{m.name}</strong>
          <span className={styles.hint}>{m.hint}</span>
          {m.id === value && <Icon name="check" size={16} className={styles.check} />}
        </button>
      ))}
    </div>
  );
}
