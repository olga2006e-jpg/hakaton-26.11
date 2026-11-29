import type { Badge } from "../../utils/shows";
import styles from "./ui.module.css";

export default function Badges({ items, onMedia = false }: { items: Badge[]; onMedia?: boolean }) {
  if (!items.length) return null;
  return (
    <div className={`${styles.badges} ${onMedia ? styles.onMedia : ""}`}>
      {items.map((b) => (
        <span key={b.text} className={styles.badge}>
          {b.text}
        </span>
      ))}
    </div>
  );
}
