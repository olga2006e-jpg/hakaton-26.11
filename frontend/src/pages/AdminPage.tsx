import { useEffect, useState } from "react";
import * as api from "../api/client";
import type { Me, Show } from "../api/types";
import { fmtDateFull } from "../components/ShowCard";

const EMPTY = {
  title: "", short_description: "", description: "", poster_url: "",
  genre: "", age_rating: 16, duration_minutes: 120, director: "",
  cast: "", gallery: [] as string[], is_premiere: false, is_active: true, sort_order: 0,
};

export default function AdminPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState("");
  const [shows, setShows] = useState<Show[]>([]);
  const [form, setForm] = useState<any>(EMPTY);
  const [editId, setEditId] = useState<number | null>(null);
  const [perf, setPerf] = useState({ starts_at: "", scene: "Основная сцена", min_price: 1000, max_price: 3000, ticket_url: "" });

  const load = () => api.adminGetShows().then(setShows).catch((e) => setError(e.message));

  useEffect(() => {
    api.authTelegram()
      .then((m: Me) => { setMe(m); if (m.is_admin) load(); })
      .catch(() => setError("Откройте админку через Telegram"));
  }, []);

  if (error) return <div className="page"><p className="hint">{error}</p></div>;
  if (!me) return <div className="page"><p className="hint">Проверяем доступ…</p></div>;
  if (!me.is_admin) return <div className="page"><p className="hint">⛔ Доступ только для сотрудников театра. Ваш ID: {me.telegram_id}</p></div>;

  const set = (k: string, v: any) => setForm({ ...form, [k]: v });

  const save = async () => {
    const data = { ...form, cast: String(form.cast).split(",").map((s: string) => s.trim()).filter(Boolean) };
    try {
      if (editId) await api.adminUpdateShow(editId, data);
      else await api.adminCreateShow(data);
      setForm(EMPTY); setEditId(null); load();
    } catch (e: any) { alert(e.message); }
  };

  const edit = (s: Show) => { setEditId(s.id); setForm({ ...s, cast: s.cast.join(", ") }); window.scrollTo(0, 0); };
  const toggle = async (s: Show) => { await api.adminUpdateShow(s.id, { ...s, is_active: !s.is_active }); load(); };
  const editing = shows.find((s) => s.id === editId);

  const addPerf = async () => {
    if (!editId || !perf.starts_at) return alert("Укажите дату и время");
    await api.adminAddPerformance(editId, { ...perf, starts_at: perf.starts_at + ":00+03:00", status: "on_sale" });
    setPerf({ ...perf, starts_at: "" }); load();
  };

  return (
    <div className="page">
      <h1>Личный кабинет</h1>
      <p className="hint">Здравствуйте, {me.first_name}!</p>

      <h2>{editId ? `Редактирование: ${form.title}` : "Новый спектакль"}</h2>
      <input className="input" placeholder="Название *" value={form.title} onChange={(e) => set("title", e.target.value)} />
      <input className="input" placeholder="Краткое описание" value={form.short_description} onChange={(e) => set("short_description", e.target.value)} />
      <textarea className="input" placeholder="Полное описание" value={form.description} onChange={(e) => set("description", e.target.value)} />
      <input className="input" placeholder="URL афиши (картинка)" value={form.poster_url} onChange={(e) => set("poster_url", e.target.value)} />
      <div className="row">
        <input className="input" placeholder="Жанр" value={form.genre} onChange={(e) => set("genre", e.target.value)} />
        <select className="input" value={form.age_rating} onChange={(e) => set("age_rating", Number(e.target.value))}>
          {[0, 6, 12, 16, 18].map((a) => <option key={a} value={a}>{a}+</option>)}
        </select>
        <input className="input" type="number" placeholder="Минут" value={form.duration_minutes} onChange={(e) => set("duration_minutes", Number(e.target.value))} />
      </div>
      <input className="input" placeholder="Режиссёр" value={form.director} onChange={(e) => set("director", e.target.value)} />
      <input className="input" placeholder="Актёры (через запятую)" value={form.cast} onChange={(e) => set("cast", e.target.value)} />
      <label className="row"><input type="checkbox" checked={form.is_premiere} onChange={(e) => set("is_premiere", e.target.checked)} /> Премьера</label>
      <div className="row">
        <button className="btn" onClick={save} disabled={!form.title}>{editId ? "Сохранить" : "Добавить спектакль"}</button>
        {editId && <button className="btn btn-secondary" onClick={() => { setEditId(null); setForm(EMPTY); }}>Отмена</button>}
      </div>

      {editId && editing && (
        <>
          <h2>Сеансы</h2>
          {(editing.performances ?? []).map((p) => (
            <div key={p.id} className="row perf">
              <span>{fmtDateFull(p.starts_at)} · {p.scene} · от {p.min_price ?? "—"} ₽</span>
              <button className="btn btn-secondary" onClick={async () => { await api.adminDeletePerformance(p.id); load(); }}>Удалить</button>
            </div>
          ))}
          <div className="row">
            <input className="input" type="datetime-local" value={perf.starts_at} onChange={(e) => setPerf({ ...perf, starts_at: e.target.value })} />
            <input className="input" placeholder="Сцена" value={perf.scene} onChange={(e) => setPerf({ ...perf, scene: e.target.value })} />
          </div>
          <div className="row">
            <input className="input" type="number" placeholder="Цена от" value={perf.min_price} onChange={(e) => setPerf({ ...perf, min_price: Number(e.target.value) })} />
            <input className="input" type="number" placeholder="Цена до" value={perf.max_price} onChange={(e) => setPerf({ ...perf, max_price: Number(e.target.value) })} />
          </div>
          <input className="input" placeholder="Ссылка покупки билета" value={perf.ticket_url} onChange={(e) => setPerf({ ...perf, ticket_url: e.target.value })} />
          <button className="btn" onClick={addPerf}>+ Добавить сеанс</button>
        </>
      )}

      <h2>Спектакли</h2>
      {shows.map((s) => (
        <div key={s.id} className="row perf">
          <span>{s.title} {!s.is_active && <em className="hint">(скрыт)</em>}</span>
          <div className="row">
            <button className="btn btn-secondary" onClick={() => toggle(s)}>{s.is_active ? "Скрыть" : "Показать"}</button>
            <button className="btn btn-secondary" onClick={() => edit(s)}>Изменить</button>
          </div>
        </div>
      ))}
    </div>
  );
}