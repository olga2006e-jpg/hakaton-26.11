import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { Show } from "../../api/types";
import { formatDayMonth, formatDuration, formatPrice, formatTime, formatWeekday } from "../../utils/format";
import { showBadges } from "../../utils/shows";
import Badges from "../ui/Badges";
import Button from "../ui/Button";
import { Skeleton } from "../ui/States";
import styles from "./ShowCard.module.css";

/** Постер с запасным вариантом, если картинка не загрузилась */
export function Poster({ src, title, className }: { src: string; title: string; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) {
    return (
      <div className={`${styles.posterFallback} ${className ?? ""}`} aria-hidden="true">
        <span>{title.charAt(0)}</span>
      </div>
    );
  }
  return (
    <img
      className={`${styles.poster} ${className ?? ""}`}
      src={src}
      alt={`Афиша спектакля «${title}»`}
      loading="lazy"
      decoding="async"
      onError={() => setBroken(true)}
    />
  );
}

/**
 * Карточка спектакля в афише. Повторяет карточку с сайта:
 * постер, дата «04/12», заглавное название и бордовая кнопка «Билеты».
 * Клик по карточке → страница спектакля; кнопка → сразу выбор билетов (короче путь).
 */
export default function ShowCard({ show }: { show: Show }) {
  const navigate = useNavigate();
  const hasTickets = show.price_from != null;

  return (
    <article className={styles.card}>
      <Link to={`/show/${show.id}`} className={styles.media}>
        <Poster src={show.poster_url} title={show.title} />
        {show.next_date && (
          <div className={styles.stamp}>
            <span className={styles.stampDate}>{formatDayMonth(show.next_date)}</span>
            <span className={styles.stampTime}>
              {formatWeekday(show.next_date)}, {formatTime(show.next_date)}
            </span>
          </div>
        )}
        <span className={styles.age}>{show.age_rating}+</span>
      </Link>

      <div className={styles.body}>
        <Badges items={showBadges(show)} />
        <Link to={`/show/${show.id}`}>
          <h2 className={styles.title}>{show.title}</h2>
        </Link>
        <p className={styles.meta}>
          {[show.genre, formatDuration(show.duration_minutes)].filter(Boolean).join(" · ")}
        </p>
        <Button block disabled={!hasTickets} onClick={() => navigate(`/booking/${show.id}`)}>
          {hasTickets ? `Билеты от ${formatPrice(show.price_from!)}` : "Скоро в продаже"}
        </Button>
      </div>
    </article>
  );
}

export function ShowCardSkeleton() {
  return (
    <div className={styles.card} aria-hidden="true">
      <Skeleton height={0} style={{ aspectRatio: "4 / 3", height: "auto" }} />
      <div className={styles.body}>
        <Skeleton width="40%" height={14} />
        <Skeleton width="80%" height={22} />
        <Skeleton width="55%" height={14} />
        <Skeleton height={48} />
      </div>
    </div>
  );
}
