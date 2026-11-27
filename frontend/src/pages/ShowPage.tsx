import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { getShow } from "../api/client";
import type { Show } from "../api/types";
import Header from "../components/Header";
import ShowCard, { fmtDateFull, getBadges } from "../components/ShowCard";

type InfoTab = "about" | "cast" | "reviews" | "venue";

export default function ShowPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const [show, setShow] = useState<Show | null>(null);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<InfoTab>("about");

  useEffect(() => {
    if (id) getShow(id).then(setShow).catch((e) => setError(e.message));
  }, [id]);

  if (error) return (
    <>
      <Header />
      <div className="page">
        <button className="btn-back" onClick={() => nav("/")}>← К афише</button>
        <p className="text-muted">{error}</p>
      </div>
    </>
  );
  if (!show) return <div className="page text-center mt-16">Загрузка…</div>;

  const badges = getBadges(show);

  return (
    <>
      <Header title={show.title} />

      <div className="show-hero">
        <img className="show-poster" src={show.poster_url} alt={show.title} />
        <div className="show-poster-overlay">
          {badges.length > 0 && (
            <div className="show-badges" style={{ marginBottom: 8 }}>
              {badges.map((b) => <span key={b.text} className={`badge ${b.cls}`}>{b.text}</span>)}
            </div>
          )}
          <h1>{show.title}</h1>
          <div className="sub">{show.genre} · {show.age_rating}+ · {show.duration_minutes} мин</div>
        </div>
      </div>

      <div className="page">
        {/* Мета-информация */}
        <div className="show-meta-grid">
          {show.author && (
            <div className="meta-item">
              <div className="meta-label">Автор</div>
              <div className="meta-value">{show.author}</div>
            </div>
          )}
          <div className="meta-item">
            <div className="meta-label">Режиссёр</div>
            <div className="meta-value">{show.director || "—"}</div>
          </div>
          <div className="meta-item">
            <div className="meta-label">Длительность</div>
            <div className="meta-value">{show.duration_minutes} мин</div>
          </div>
          <div className="meta-item">
            <div className="meta-label">Возраст</div>
            <div className="meta-value">{show.age_rating}+</div>
          </div>
          {show.rating_yandex && (
            <div className="meta-item">
              <div className="meta-label">Рейтинг Яндекс Афиши</div>
              <div className="meta-value">⭐ {show.rating_yandex}</div>
            </div>
          )}
        </div>

        {/* Кнопки информации */}
        <div className="info-tabs">
          <button className={`info-tab ${activeTab === "about" ? "active" : ""}`} onClick={() => setActiveTab("about")}>
            <span className="info-tab-icon">📖</span>О спектакле
          </button>
          <button className={`info-tab ${activeTab === "cast" ? "active" : ""}`} onClick={() => setActiveTab("cast")}>
            <span className="info-tab-icon">🎭</span>Состав
          </button>
          <button className={`info-tab ${activeTab === "reviews" ? "active" : ""}`} onClick={() => setActiveTab("reviews")}>
            <span className="info-tab-icon">⭐</span>Отзывы
          </button>
          <button className={`info-tab ${activeTab === "venue" ? "active" : ""}`} onClick={() => setActiveTab("venue")}>
            <span className="info-tab-icon">📍</span>Зал
          </button>
        </div>

        {/* Панель информации */}
        <div className="info-panel">
          {activeTab === "about" && (
            <>
              <h4>О спектакле</h4>
              <div className="show-description">
                {show.description.split("\n\n").map((p, i) => <p key={i}>{p}</p>)}
              </div>
            </>
          )}
          {activeTab === "cast" && (
            <>
              <h4>Состав исполнителей</h4>
              <div className="cast-list">
                {show.cast.map((c, i) => (
                  <div key={i} className="cast-item">
                    <span>{c.actor}</span>
                    <span className="cast-role">{c.role}</span>
                  </div>
                ))}
              </div>
            </>
          )}
          {activeTab === "reviews" && (
            <>
              <h4>Отзывы зрителей</h4>
              <p style={{ fontStyle: "italic", marginBottom: 12 }}>
                «Потрясающая игра актёров, огромное количество режиссёрских находок.
                Необыкновенные говорящие технологии и свет, стильное оформление и
                настоящая магия театра.»
              </p>
              <p className="text-muted" style={{ fontSize: 13 }}>— Мария Ш., Яндекс Афиша</p>
              <p style={{ fontStyle: "italic", marginTop: 16, marginBottom: 12 }}>
                «Два акта проходят на одном дыхании. Спектакль проникает под кожу.
                Не наблюдаешь, а проживаешь эту историю.»
              </p>
              <p className="text-muted" style={{ fontSize: 13 }}>— Анастасия О., Яндекс Афиша</p>
            </>
          )}
          {activeTab === "venue" && (
            <>
              <h4>Как добраться</h4>
              <p><strong>Адрес:</strong> Москва, ул. Покровка, 50/2, стр. 1</p>
              <p style={{ marginTop: 8 }}><strong>Метро:</strong> Курская, Чкаловская</p>
              <p style={{ marginTop: 8 }}><strong>Вход:</strong> со двора, через арку</p>
              <p style={{ marginTop: 12, fontSize: 13, color: "var(--brand-gray)" }}>
                Двери зала открываются за 30 минут до начала спектакля.
                Просим занимать места согласно купленным билетам.
              </p>
            </>
          )}
        </div>

        {/* Сеансы */}
        <div className="perf-list">
          <h3>Ближайшие сеансы</h3>
          {(show.performances ?? []).length === 0 && (
            <p className="text-muted">Сеансы скоро появятся.</p>
          )}
          {(show.performances ?? []).map((p) => {
            const isSoldOut = p.status === "sold_out";
            return (
              <div key={p.id} className="perf-row">
                <div>
                  <div className="perf-date">{fmtDateFull(p.starts_at)}</div>
                  <div className="perf-time">
                    {p.scene === "small" ? "Малая сцена" : "Основная сцена"}
                    {p.min_price != null && ` · от ${p.min_price} ₽`}
                  </div>
                </div>
                {isSoldOut ? (
                  <span className="badge badge-soldout">Билетов нет</span>
                ) : p.ticket_url ? (
                  <button
                    className="btn-ticket"
                    onClick={() => nav(`/performance/${p.id}`)}
                  >
                    Билеты
                  </button>
                ) : (
                  <span className="text-muted">—</span>
                )}
              </div>
            );
          })}
        </div>

        <button
          className="btn-primary"
          style={{ marginTop: 16 }}
          onClick={() => {
            const firstAvailable = show.performances?.find((p) => p.status === "on_sale" && p.ticket_url);
            if (firstAvailable) nav(`/performance/${firstAvailable.id}`);
            else alert("Нет доступных сеансов");
          }}
        >
          🎟 Купить билет
        </button>
      </div>
    </>
  );
}