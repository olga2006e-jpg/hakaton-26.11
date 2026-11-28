import { useState, type ReactNode } from "react";
import type { Performance, ProductionCredit, ShowWithPerformances } from "../../api/types";
import { haptic } from "../../telegram/webapp";
import {
  formatDayMonth,
  formatDuration,
  formatPrice,
  formatTime,
  formatWeekday,
  sceneLabel,
} from "../../utils/format";
import { buildCredits } from "../../utils/credits";
import { resolvePosterUrl } from "../../utils/posters";
import { isBuyable, showBadges, upcoming } from "../../utils/shows";
import Badges from "../ui/Badges";
import FitTitle from "../ui/FitTitle";
import Icon from "../ui/Icon";
import { Skeleton } from "../ui/States";
import Poster from "../Poster/Poster";
import styles from "./ShowDetails.module.css";

interface Props {
  show: ShowWithPerformances;
  selectedId: number | null;
  onSelect: (perf: Performance) => void;
  /** Строка под списком сеансов (выбранный сеанс и цена) */
  afterSessions?: ReactNode;
}

/** Сворачиваемый раздел на нативных <details>/<summary>: доступен с клавиатуры и для скринридеров, закрыт по умолчанию */
function Fold({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <details className={styles.fold}>
      <summary>
        <span>{title}</span>
        <Icon name="chevron" size={18} />
      </summary>
      <div className={styles.foldBody}>{children}</div>
    </details>
  );
}

/** Портрет участника: только утверждённые изображения; если файл не открылся — просто не показываем */
function CreditPhoto({ src, name }: { src: string; name: string }) {
  const [failed, setFailed] = useState(false);
  const url = resolvePosterUrl(src);
  if (!url || failed) return null;
  return <img className={styles.creditPhoto} src={url} alt={`Портрет: ${name}`} loading="lazy" decoding="async" onError={() => setFailed(true)} />;
}

function CreditsList({ items }: { items: ProductionCredit[] }) {
  return (
    <ul className={styles.credits} data-testid="credits">
      {items.map((c, i) => (
        <li key={`${c.role}-${c.name}-${i}`}>
          {c.photo_url ? <CreditPhoto src={c.photo_url} name={c.name} /> : null}
          <div className={styles.creditText}>
            <span className={styles.creditRole}>{c.role}</span>
            <strong className={styles.creditName}>{c.name}</strong>
            {c.note ? <span className={styles.creditNote}>{c.note}</span> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function ShowDetails({ show, selectedId, onSelect, afterSessions }: Props) {
  const sessions = upcoming(show.performances);
  const credits = buildCredits(show);
  const paragraphs = [show.short_description, ...show.description.split(/\n{2,}/)].filter(
    (t, i, a) => t.trim() && a.indexOf(t) === i,
  );

  return (
    <div>
      {/* ---------- Постер + главное о спектакле (бейджи и факты рядом), название — на всю ширину ---------- */}
      <div className={styles.top}>
        <div className={styles.hero}>
          <Poster src={show.poster_url} title={show.title} ratio="3 / 4" priority />
        </div>
        <div className={styles.meta}>
          <Badges items={showBadges(show)} />
          <ul className={styles.facts}>
            {show.genre && <li>{show.genre}</li>}
            <li>{formatDuration(show.duration_minutes)}</li>
            <li>{show.age_rating}+</li>
          </ul>
        </div>
      </div>
      <FitTitle as="h1" className={styles.title} max={13}>
        {show.title}
      </FitTitle>

      {/* ---------- Сеансы ---------- */}
      <section className={styles.sessionsBlock} aria-labelledby="sessions-title">
        <h2 id="sessions-title" className="section-title">
          Выберите сеанс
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
                      {p.status === "sold_out"
                        ? "Продано"
                        : !buyable
                          ? "Недоступно"
                          : p.min_price != null
                            ? `от ${formatPrice(p.min_price)}`
                            : "В продаже"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {afterSessions}
      </section>

      {/* ---------- Второстепенное: свёрнуто по умолчанию, содержимое не удалено ---------- */}
      <div className={styles.folds}>
        {paragraphs.length > 0 && (
          <Fold title="О спектакле">
            <div className={styles.text}>
              {paragraphs.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
          </Fold>
        )}
        {credits.length > 0 && (
          <Fold
            title={
              <span className={styles.twoLine}>
                <span>Авторы</span>
                <span>и постановщики</span>
              </span>
            }
          >
            <CreditsList items={credits} />
          </Fold>
        )}
        {show.cast.length > 0 && (
          <Fold title="В ролях">
            <dl className={styles.people}>
              {show.cast.map((c, i) => (
                <div key={`${c.actor}-${i}`}>
                  <dt>{c.role}</dt>
                  <dd>{c.actor}</dd>
                </div>
              ))}
            </dl>
          </Fold>
        )}
      </div>
    </div>
  );
}

export function ShowDetailsSkeleton() {
  return (
    <div aria-hidden="true">
      <div className={styles.top}>
        <div className={styles.hero}>
          <Skeleton height={0} style={{ aspectRatio: "3 / 4", height: "auto" }} />
        </div>
        <div className={styles.meta}>
          <Skeleton width="70%" height={18} />
          <Skeleton width="60%" height={14} />
        </div>
      </div>
      <Skeleton width="80%" height={22} style={{ marginTop: 10 }} />
      <div className="section">
        <Skeleton height={64} style={{ marginBottom: 8 }} />
        <Skeleton height={64} />
      </div>
    </div>
  );
}
