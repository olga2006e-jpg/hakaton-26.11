import { useEffect, useState } from "react";
import { getShows } from "../api/client";
import type { Show } from "../api/types";
import ShowCard from "../components/ShowCard";

export default function HomePage() {
  const [shows, setShows] = useState<Show[]>([]);
  const [query, setQuery] = useState("");
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");

  useEffect(() => {
    getShows()
      .then((data) => { setShows(data); setState("ok"); })
      .catch(() => setState("error"));
  }, []);

  const filtered = shows.filter((s) =>
    s.title.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div className="page">
      <header className="header">
        <h1>🎭 Театр на Покровке</h1>
        <p className="hint">Афиша спектаклей</p>
      </header>
      <input
        className="input"
        placeholder="Поиск спектакля…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {state === "loading" && <p className="hint">Загрузка афиши…</p>}
      {state === "error" && <p className="hint">Не удалось загрузить афишу. Попробуйте позже.</p>}
      {state === "ok" && filtered.length === 0 && (
        <p className="hint">Пока нет спектаклей. Загляните позже!</p>
      )}
      <div className="grid">
        {filtered.map((s) => <ShowCard key={s.id} show={s} />)}
      </div>
    </div>
  );
}