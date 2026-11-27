import { useState } from "react";
import type { Performance, ShowWithPerformances } from "../../api/types";
import { haptic } from "../../telegram/webapp";
import {
  formatDayMonth,
  formatDuration,
  formatPrice,
  formatTime,
  formatWeekday,
  sceneLabel,
} from "../../utils/format";
import { shareShow, showDeepLink } from "../../utils/links";
import { isBuyable, showBadges, upcoming } from "../../utils/shows";
import Badges from "../ui/Badges";
import Icon from "../ui/Icon";
import { Skeleton } from "../ui/States";
import { Poster } from "../ShowCard/ShowCard";
import styles from "./ShowDetails.module.css";

interface Props {
  show: ShowWithPerformances;
  selectedId: number | null;
  onSelect: (perf: Performance) => void;
}

const LONG_TEXT = 320; // после стольких символов сворачиваем описание

export default function ShowDetails({ show, selectedId, onSelect }: Props) {
  const [expanded, setExpanded] = useState(false);
  const sessions = upcoming(show.performances);
  const isLong = show.description.length > LONG_TEXT;
  const paragraphs = show.description.split(/\n{2,}/).filter(Boolean);

  return (
    <div>
      {/* ---------- Постер и заголовок ---------- */}
      <div className={styles.hero}>
        <Poster src={show.poster_url} title={show.title} className={styles.heroImage} />
      </div>

      <div className={styles.head}>
        <Badges items={showBadges(show)} />
        <div className={styles.titleRow}>
          <h1 className={styles.title}>{show.title}</h1>
          {showDeepLink(show.id) && (
            <button className={styles.share} onClick={() => shareShow(show)} aria-label="Поделиться">
              <Icon name="share" size={20} />
            </button>
          )}
        </div>
        {show.short_description && <p className={styles.lead}>{show.short_description}</p>}

        {/* Мета-данные: жанр, возраст, длительность, рейтинг */}
        <ul className={styles.facts}>
          {show.genre && <li>{show.genre}</li>}
          <li>{show.age_rating}+</li>
          <li>
            <Icon name="clock" size={14} /> {formatDuration(show.duration_minutes)}
          </li>
          {show.rating_yandex != null && (
            <li title="Рейтинг Яндекс Афиши">
              <Icon name="star" size={14} /> {show.rating_yandex}
            </li>
          )}
        </ul>
      </div>

      {/* ---------- Сеансы ---------- */}
      <section className="section" aria-labelledby="sessions-title">
        <h2 id="sessions-title" className="section-title">
          Сеансы
        </h2>
        {sessions.length === 0 ? (
          <p className="muted">Новые даты скоро появятся. Следите за анонсами в канале театра.</p>
        ) : (
          <ul className={styles.sessions} role="radiogroup" aria-label="Выберите сеанс">
            {sessions.map((p) => {
              const buyable = isBuyable(p);
              const active = p.id === selectedId;
              return (
                <li key={p.id}>
                  <button
                    role="radio"
                    aria-checked={active}
                    disabled={!buyable}
                    className={`${styles.session} ${active ? styles.sessionActive : ""}`}
                    onClick={() => {
                      haptic.selection();
                      onSelect(p);
                    }}
                  >
                    <span className={styles.sessionDate}>{formatDayMonth(p.starts_at)}</span>
                    <span className={styles.sessionInfo}>
                      <strong>
                        {formatWeekday(p.starts_at)}, {formatTime(p.starts_at)}
                      </strong>
                      <span className="muted small">{sceneLabel(p.scene)}</span>
                    </span>
                    <span className={styles.sessionPrice}>
                      {buyable
                        ? p.min_price != null
                          ? `от ${formatPrice(p.min_price)}`
                          : "В продаже"
                        : "Билетов нет"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* ---------- Описание ---------- */}
      {paragraphs.length > 0 && (
        <section className="section">
          <h2 className="section-title">О спектакле</h2>
          <div className={`${styles.text} ${isLong && !expanded ? styles.clamped : ""}`}>
            {paragraphs.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
          {isLong && (
            <button className={styles.more} onClick={() => setExpanded((v) => !v)}>
              {expanded ? "Свернуть" : "Читать полностью"}
            </button>
          )}
        </section>
      )}

      {/* ---------- Создатели и актёры ---------- */}
      {(show.author || show.director) && (
        <section className="section">
          <h2 className="section-title">Создатели</h2>
          <dl className={styles.people}>
            {show.author && (
              <div>
                <dt>Автор</dt>
                <dd>{show.author}</dd>
              </div>
            )}
            {show.director && (
              <div>
                <dt>Режиссёр</dt>
                <dd>{show.director}</dd>
              </div>
            )}
          </dl>
        </section>
      )}

      {show.cast.length > 0 && (
        <section className="section">
          <h2 className="section-title">В ролях</h2>
          <dl className={styles.people}>
            {show.cast.map((c, i) => (
              <div key={`${c.actor}-${i}`}>
                <dt>{c.role}</dt>
                <dd>{c.actor}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  );
}

export function ShowDetailsSkeleton() {
  return (
    <div aria-hidden="true">
      <Skeleton height={0} style={{ aspectRatio: "4 / 3", height: "auto" }} />
      <div className={styles.head}>
        <Skeleton width={90} height={18} />
        <Skeleton width="85%" height={28} />
        <Skeleton width="60%" height={16} />
        <Skeleton width="70%" height={16} />
      </div>
      <div className="section">
        <Skeleton height={64} style={{ marginBottom: 8 }} />
        <Skeleton height={64} />
      </div>
    </div>
  );
}
