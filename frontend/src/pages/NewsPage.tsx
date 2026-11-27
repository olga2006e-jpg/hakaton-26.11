import Button from "../components/ui/Button";
import PageHeader from "../components/ui/PageHeader";
import { news } from "../data/news";
import { theatre } from "../data/theatre";
import { openTelegramLink } from "../telegram/webapp";
import styles from "./pages.module.css";

const formatNewsDate = (date: string) =>
  new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" }).format(new Date(date));

export default function NewsPage() {
  return (
    <div className="page">
      <PageHeader title="Новости" subtitle="Премьеры и события театра" />

      <ul className={styles.news}>
        {news.map((n) => (
          <li key={n.id} className={styles.newsItem}>
            <div className={styles.newsMeta}>
              <time dateTime={n.date}>{formatNewsDate(n.date)}</time>
              {n.tag && <span className={styles.newsTag}>{n.tag}</span>}
            </div>
            <h2>{n.title}</h2>
            <p>{n.text}</p>
          </li>
        ))}
      </ul>

      <div className={styles.channelCard}>
        <h2>Все анонсы — в канале</h2>
        <p>Подпишитесь, чтобы первыми узнавать о премьерах и открытии продаж.</p>
        <Button onClick={() => openTelegramLink(theatre.links.telegram)}>Открыть канал</Button>
      </div>
    </div>
  );
}
