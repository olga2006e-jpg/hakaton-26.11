import { useState, type ReactNode } from "react";
import type { ProductionCredit, ShowWithPerformances } from "../../api/types";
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
  /** Кнопка «Выбрать места» — часть содержимого страницы: стоит сразу над блоком «О спектакле», а не прикреплена к низу экрана */
  cta?: ReactNode;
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

export default function ShowDetails({ show, cta }: Props) {
  const buyable = upcoming(show.performances).filter(isBuyable);
  const next = buyable[0];
  const credits = buildCredits(show);
  const paragraphs = [show.short_description, ...show.description.split(/\n{2,}/)].filter(
    (t, i, a) => t.trim() && a.indexOf(t) === i,
  );

  return (
    <div>
      {/* ---------- Как в афише: постер слева, справа бейджи, название и факты ---------- */}
      <div className={styles.top}>
        <div className={styles.hero}>
          <Poster src={show.poster_url} title={show.title} fill priority />
        </div>
        <div className={styles.meta}>
          <Badges items={showBadges(show)} />
          <FitTitle as="h1" className={styles.title} max={15}>
            {show.title}
          </FitTitle>
          <ul className={styles.facts}>
            {show.genre && <li>{show.genre}</li>}
            <li>{formatDuration(show.duration_minutes)}</li>
            <li>{show.age_rating}+</li>
          </ul>
          {next ? (
            <p className={styles.next}>
              <strong>
                {formatDayMonth(next.starts_at)} · {formatWeekday(next.starts_at)}, {formatTime(next.starts_at)}
              </strong>
              <span className="muted">
                {sceneLabel(next.scene)}
                {next.min_price != null ? ` · от ${formatPrice(next.min_price)}` : ""}
              </span>
            </p>
          ) : (
            <p className={`muted ${styles.next}`}>Новые даты скоро появятся. Следите за анонсами театра.</p>
          )}
        </div>
      </div>

      {cta && <div className={styles.cta}>{cta}</div>}

      {/* ---------- Второстепенное: свёрнуто по умолчанию, содержимое не удалено ---------- */}
      <div className={styles.folds}>
        {paragraphs.length > 0 && (
          <Fold title="О спектакле">
            <div className={styles.text}>
              {paragraphs.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
              {show.source_note?.trim() && <p className="muted small">Источник: {show.source_note}</p>}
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
          <Skeleton height="100%" style={{ position: "absolute", inset: 0 }} />
        </div>
        <div className={styles.meta}>
          <Skeleton width="50%" height={14} />
          <Skeleton width="85%" height={22} />
          <Skeleton width="70%" height={14} />
        </div>
      </div>
      <Skeleton height={48} style={{ marginTop: 14 }} />
    </div>
  );
}
