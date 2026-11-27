import { useEffect, useState } from "react";
import { getShows } from "../api/client";
import type { Show } from "../api/types";
import Header from "../components/Header";
import ShowCard from "../components/ShowCard";

const MONTHS = [
  { key: "december", label: "Декабрь" },
  { key: "january", label: "Январь" },
  { key: "small", label: "Малая сцена" },
];

export default function HomePage() {
  const [shows, setShows] = useState<Show[]>([]);
  const [activeMonth, setActiveMonth] = useState("december");
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");

  useEffect(() => {
    setState("loading");
    getShows(activeMonth)
      .then((data) => { setShows(data); setState("ok"); })
      .catch(() => setState("error"));
  }, [activeMonth]);

  return (
    <>
      <Header />
      <div className="page">
        <h1 style={{ fontSize: 32, marginBottom: 4, textTransform: "uppercase" }}>Афиша</h1>
        <p className="text-muted" style={{ marginBottom: 16 }}>Расписание и билеты</p>

        <div className="month-filter">
          {MONTHS.map((m) => (
            <button
              key={m.key}
              className={activeMonth === m.key ? "active" : ""}
              onClick={() => setActiveMonth(m.key)}
            >
              {m.label}
            </button>
          ))}
        </div>

        {state === "loading" && (
          <div className="empty-state">
            <div className="empty-state-icon">⏳</div>
            <p>Загрузка афиши…</p>
          </div>
        )}
        {state === "error" && (
          <div className="empty-state">
            <div className="empty-state-icon">⚠️</div>
            <p>Не удалось загрузить афишу. Попробуйте позже.</p>
          </div>
        )}
        {state === "ok" && shows.length === 0 && (
          <div className="empty-state">
            <div className="empty-state-icon">🎭</div>
            <p>В этом месяце спектаклей пока нет. Загляните позже!</p>
          </div>
        )}
        {state === "ok" && shows.length > 0 && (
          <div className="show-list">
            {shows.map((s) => <ShowCard key={s.id} show={s} />)}
          </div>
        )}
      </div>

      <footer className="site-footer">
        <div className="footer-inner">
          <div className="footer-links">
            <a href="https://pokrovka-teatr.ru" target="_blank" rel="noreferrer">Сайт театра</a>
            <a href="https://vk.com/pokrovkateatr" target="_blank" rel="noreferrer">ВКонтакте</a>
            <a href="https://t.me/pokrovkateatr" target="_blank" rel="noreferrer">Telegram</a>
          </div>
          <div className="footer-copy">
            © 2026 ГБУК г. Москвы «Театр на Покровке»
          </div>
        </div>
      </footer>
    </>
  );
}