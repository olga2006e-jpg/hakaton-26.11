import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { getShow } from "../api/client";
import type { Show } from "../api/types";
import { fmtDate } from "../components/ShowCard";
import { openTicket } from "../telegram";

const STATUS: Record<string, string> = {
  on_sale: "В продаже",
  sold_out: "Распродано",
  cancelled: "Отменён",
};

export default function ShowPage() {
  const { id } = useParams();
  const [show, setShow] = useState<Show | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (id) getShow(id).then(setShow).catch((e) => setError(e.message));
  }, [id]);

  if (error) return <div className="page"><Link to="/" className="hint">← Афиша</Link><p className="hint">{error}</p></div>;
  if (!show) return <div className="page"><p className="hint">Загрузка…</p></div>;

  return (
    <div className="page">
      <Link to="/" className="hint">← Афиша</Link>
      <img className="poster" src={show.poster_url} alt={show.title} />
      <h1>{show.title} {show.is_premiere && <span className="badge">Премьера</span>}</h1>
      <div className="chips">
        <span className="chip">{show.genre}</span>
        <span className="chip">{show.age_rating}+</span>
        <span className="chip">{show.duration_minutes} мин</span>
      </div>
      <p>{show.description}</p>
      {show.director && <p className="hint">Режиссёр: {show.director}</p>}
      {show.cast.length > 0 && <p className="hint">В ролях: {show.cast.join(", ")}</p>}

      <h2>Сеансы</h2>
      {(show.performances ?? []).length === 0 && <p className="hint">Сеансы скоро появятся.</p>}
      {(show.performances ?? []).map((p) => (
        <div key={p.id} className="row perf">
          <div>
            <strong>{fmtDate(p.starts_at)}</strong>
            <p className="hint">{p.scene}{p.min_price != null && ` · от ${p.min_price} ₽`}</p>
          </div>
          {p.status === "on_sale" && p.ticket_url ? (
            <button className="btn" onClick={() => openTicket(p.ticket_url)}>🎟 Купить билет</button>
          ) : (
            <span className="hint">{STATUS[p.status] ?? p.status}</span>
          )}
        </div>
      ))}
    </div>
  );
}