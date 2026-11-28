import { Link, useNavigate } from "react-router-dom";
import type { Show } from "../../api/types";
import { formatDayMonth, formatDuration, formatPrice, formatTime, formatWeekday } from "../../utils/format";
import { config } from "../../config";
import { showBadges } from "../../utils/shows";
import Poster from "../Poster/Poster";
import Badges from "../ui/Badges";
import Button from "../ui/Button";
import FitTitle from "../ui/FitTitle";
import { Skeleton } from "../ui/States";
import styles from "./ShowCard.module.css";

/**
 * Компактная карточка афиши: слева постер 3:4, справа название, дата, жанр и кнопка покупки.
 * Клик по постеру/названию → страница спектакля; кнопка → сразу выбор мест (пока покупка не включена — страница спектакля).
 */
export default function ShowCard({ show }: { show: Show }) {
  const navigate = useNavigate();
  const hasTickets = show.price_from != null;

  return (
    <article className={styles.card}>
      <Link to={`/show/${show.id}`} className={styles.media} aria-label={`Открыть спектакль «${show.title}»`}>
        <Poster src={show.poster_url} title={show.title} ratio="3 / 4" />
        <span className={styles.age}>{show.age_rating}+</span>
      </Link>

      <div className={styles.body}>
        <Badges items={showBadges(show)} />
        <Link to={`/show/${show.id}`} className={styles.titleLink}>
          <FitTitle as="h2" className={styles.title} max={11}>
            {show.title}
          </FitTitle>
        </Link>
        {show.next_date && (
          <p className={styles.date}>
            {formatDayMonth(show.next_date)} · {formatWeekday(show.next_date)}, {formatTime(show.next_date)}
          </p>
        )}
        <p className={styles.meta}>{[show.genre, formatDuration(show.duration_minutes)].filter(Boolean).join(" · ")}</p>
        <Button
          block
          size="sm"
          className={styles.buy}
          disabled={!hasTickets}
          onClick={() => navigate(config.purchasingEnabled ? `/booking/${show.id}` : `/show/${show.id}`)}
        >
          {hasTickets
            ? config.purchasingEnabled
              ? `Билеты от ${formatPrice(show.price_from!)}`
              : `Подробнее · от ${formatPrice(show.price_from!)}`
            : "Скоро в продаже"}
        </Button>
      </div>
    </article>
  );
}

export function ShowCardSkeleton() {
  return (
    <div className={styles.card} aria-hidden="true">
      <div className={styles.media}>
        <Skeleton height={0} style={{ aspectRatio: "3 / 4", height: "auto" }} />
      </div>
      <div className={styles.body}>
        <Skeleton width="45%" height={12} />
        <Skeleton width="85%" height={18} />
        <Skeleton width="60%" height={12} />
        <Skeleton height={44} />
      </div>
    </div>
  );
}
