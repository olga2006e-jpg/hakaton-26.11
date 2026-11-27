import { Link } from "react-router-dom";
import type { Show } from "../api/types";

export function fmtDate(iso?: string | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("ru-RU", {
    day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
  });
}

export default function ShowCard({ show }: { show: Show }) {
  return (
    <Link to={`/show/${show.id}`} className="card">
      <div className="card-img-wrap">
        {show.is_premiere && <span className="badge">Премьера</span>}
        <img className="card-img" src={show.poster_url} alt={show.title} loading="lazy" />
      </div>
      <div className="card-body">
        <h3 className="card-title">{show.title}</h3>
        <p className="hint">{show.genre} · {show.age_rating}+ · {show.duration_minutes} мин</p>
        {show.price_from != null && <p className="price">от {show.price_from} ₽</p>}
        {show.next_date && <p className="hint">Ближайший: {fmtDate(show.next_date)}</p>}
      </div>
    </Link>
  );
}