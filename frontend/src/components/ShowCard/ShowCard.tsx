import { Link, useNavigate } from "react-router-dom";
import type { Show } from "../../api/types";
import { formatDayMonth, formatDuration, formatPrice, formatTime, formatWeekday } from "../../utils/format";
import { config } from "../../config";
import { usePortraitAsset } from "../../utils/portrait";
import { showBadges } from "../../utils/shows";
import Poster from "../Poster/Poster";
import Badges from "../ui/Badges";
import Button from "../ui/Button";
import FitTitle from "../ui/FitTitle";
import { Skeleton } from "../ui/States";
import styles from "./ShowCard.module.css";

/** «0.66 / 1» или «3 / 4» → w/h */
const ratioNum = (r: string) => {
  const [a, b] = r.split("/").map((x) => parseFloat(x));
  return a > 0 && b > 0 ? a / b : 0.75;
};

/**
 * Карточка афиши: слева вертикальный постер (сверху), справа название, дата, жанр и кнопка покупки.
 * Клик по постеру/названию → страница спектакля; кнопка → сразу выбор мест (пока покупка не включена — страница спектакля).
 */
export default function ShowCard({ show }: { show: Show }) {
  const navigate = useNavigate();
  const hasTickets = show.price_from != null;
  // Вертикальная афиша слева: официальная афиша, затем вертикальное фото из галереи; горизонтальное не растягиваем
  const art = usePortraitAsset(show);
  // Прошедшие даты как «ближайшие» не показываем
  const candidate = show.nearest_date ?? show.next_date ?? null;
  const nearest = candidate && new Date(candidate).getTime() > Date.now() ? candidate : null;

  return (
    <article className={styles.card}>
      <Link to={`/show/${show.id}`} className={styles.media} style={{ "--r": ratioNum(art.ratio) } as React.CSSProperties} aria-label={`Открыть спектакль «${show.title}»`}>
        <Poster src={art.src} title={show.title} ratio={art.ratio} />
        <span className={styles.age}>{show.age_rating}+</span>
      </Link>

      <div className={styles.body}>
        <div className={styles.info}>
          <Badges items={showBadges(show)} />
          <Link to={`/show/${show.id}`} className={styles.titleLink}>
            <FitTitle as="h2" className={styles.title} max={16} min={10}>
              {show.title}
            </FitTitle>
          </Link>
          <p className={styles.dateLabel}>Ближайшая дата:</p>
          <p className={styles.date} data-testid="card-date">
            {nearest ? `${formatDayMonth(nearest)} · ${formatWeekday(nearest)}, ${formatTime(nearest)}` : "пока не назначена"}
          </p>
          <p className={styles.meta}>{[show.genre, formatDuration(show.duration_minutes)].filter(Boolean).join(" · ")}</p>
          {show.short_description?.trim() && <p className={styles.blurb}>{show.short_description}</p>}
        </div>
        <Button
          block
          size="sm"
          className={styles.buy}
          disabled={!hasTickets}
          aria-label={hasTickets ? `Билеты от ${formatPrice(show.price_from!)}` : undefined}
          onClick={() => navigate(config.purchasingEnabled ? `/booking/${show.id}` : `/show/${show.id}`)}
        >
          {hasTickets ? `От ${formatPrice(show.price_from!)}` : "Скоро в продаже"}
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
