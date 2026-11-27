import { useNavigate } from "react-router-dom";
import type { Show } from "../api/types";

const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня",
                "июля", "августа", "сентября", "октября", "ноября", "декабря"];

export function fmtDateShort(iso?: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  return { day: d.getDate(), month: MONTHS[d.getMonth()] };
}

export function fmtDateFull(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString("ru-RU", {
    day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
  });
}

export function getBadges(show: Show) {
  const badges: { text: string; cls: string }[] = [];
  if (show.is_world_premiere) badges.push({ text: "Мировая премьера", cls: "badge-world" });
  else if (show.is_premiere) badges.push({ text: "Премьера", cls: "badge-premiere" });
  if (show.is_hit) badges.push({ text: "Хит театра", cls: "badge-hit" });
  if (show.is_family) badges.push({ text: "Для всей семьи", cls: "badge-family" });
  return badges;
}

export default function ShowCard({ show }: { show: Show }) {
  const nav = useNavigate();
  const date = fmtDateShort(show.next_date);
  const badges = getBadges(show);

  return (
    <div className="show-row" onClick={() => nav(`/show/${show.id}`)}>
      <div className="show-date">
        {date ? (
          <>
            <span className="day">{date.day}</span>
            <span className="month">{date.month}</span>
          </>
        ) : (
          <span className="day" style={{ fontSize: 14, color: "var(--brand-gray)" }}>—</span>
        )}
      </div>
      <div className="show-info">
        <h3>{show.title}</h3>
        <p className="show-meta">
          {show.genre} · {show.age_rating}+ · {show.duration_minutes} мин
        </p>
        {badges.length > 0 && (
          <div className="show-badges">
            {badges.map((b) => <span key={b.text} className={`badge ${b.cls}`}>{b.text}</span>)}
          </div>
        )}
      </div>
      <button
        className="btn-ticket"
        disabled={show.price_from == null}
        onClick={(e) => {
          e.stopPropagation(); // не даём клику по строке сработать
          nav(`/show/${show.id}`); // ведём на страницу спектакля
        }}
      >
        {show.price_from != null ? `от ${show.price_from} ₽` : "Нет билетов"}
      </button>
    </div>
  );
}