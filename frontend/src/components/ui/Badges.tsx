import type { Badge } from "../../utils/shows";
import styles from "./ui.module.css";

export default function Badges({ items }: { items: Badge[] }) {
  if (!items.length) return null;
  return (
    <div className={styles.badges}>
      {items.map((b) => (
        <span key={b.text} className={`${styles.badge} ${styles[`badge_${b.tone}`]}`}>
          {b.text}
        </span>
      ))}
    </div>
  );
}
