import { useState, type FormEvent } from "react";
import { api } from "../../api/client";
import type { Performance, PerformanceInput } from "../../api/types";
import Button from "../../components/ui/Button";
import Icon from "../../components/ui/Icon";
import { confirmAction } from "../../telegram/webapp";
import { formatDateTime, formatPrice, isPast, sceneLabel } from "../../utils/format";
import { toMoscowIso } from "./adminUtils";
import styles from "./admin.module.css";

interface Props {
  showId: number;
  performances: Performance[];
  onChanged: () => void; // перезагрузить данные после изменения
  onMessage: (text: string, tone: "ok" | "error") => void;
}

const EMPTY = { date: "", scene: "main", min_price: 1500, max_price: 3500, ticket_url: "", status: "on_sale" };

const STATUS: Record<string, string> = { on_sale: "В продаже", sold_out: "Продано", cancelled: "Отменён" };

export default function PerformanceManager({ showId, performances, onChanged, onMessage }: Props) {
  const [draft, setDraft] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const sorted = [...performances].sort((a, b) => a.starts_at.localeCompare(b.starts_at));

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (draft.min_price > draft.max_price) return onMessage("Цена «от» больше цены «до»", "error");
    if (draft.ticket_url && !/^https:\/\//.test(draft.ticket_url))
      return onMessage("Ссылка на билеты должна начинаться с https://", "error");

    const body: PerformanceInput = {
      starts_at: toMoscowIso(draft.date),
      scene: draft.scene,
      ticket_url: draft.ticket_url.trim(),
      min_price: draft.min_price,
      max_price: draft.max_price,
      status: draft.status as PerformanceInput["status"],
    };
    setSaving(true);
    try {
      await api.admin.addPerformance(showId, body);
      setDraft({ ...EMPTY, scene: draft.scene, min_price: draft.min_price, max_price: draft.max_price });
      onMessage("Сеанс добавлен", "ok");
      onChanged();
    } catch (err) {
      onMessage((err as Error).message, "error");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (p: Performance) => {
    const ok = await confirmAction(`Удалить сеанс ${formatDateTime(p.starts_at)}? Это нельзя отменить.`);
    if (!ok) return;
    try {
      await api.admin.deletePerformance(p.id);
      onMessage("Сеанс удалён", "ok");
      onChanged();
    } catch (err) {
      onMessage((err as Error).message, "error");
    }
  };

  return (
    <section className="section">
      <h2 className="section-title">Сеансы</h2>

      {sorted.length === 0 && <p className="muted">Сеансов пока нет — добавьте первый ниже.</p>}

      <ul className={styles.perfList}>
        {sorted.map((p) => (
          <li key={p.id} className={isPast(p.starts_at) ? styles.past : ""}>
            <div>
              <strong>{formatDateTime(p.starts_at)}</strong>
              <span className="muted small">
                {sceneLabel(p.scene)} · {p.min_price != null ? formatPrice(p.min_price) : "—"}–
                {p.max_price != null ? formatPrice(p.max_price) : "—"} · {STATUS[p.status] ?? p.status}
                {!p.ticket_url && " · ⚠ нет ссылки на билеты"}
              </span>
            </div>
            <button className={styles.iconBtn} onClick={() => remove(p)} aria-label="Удалить сеанс">
              <Icon name="trash" size={18} />
            </button>
          </li>
        ))}
      </ul>

      <form className={styles.form} onSubmit={add} style={{ marginTop: 16 }}>
        <h3>Новый сеанс</h3>
        <div className={styles.grid2}>
          <label className={styles.field}>
            <span>Дата и время (МСК) *</span>
            <input type="datetime-local" required value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
          </label>
          <label className={styles.field}>
            <span>Сцена</span>
            <select value={draft.scene} onChange={(e) => setDraft({ ...draft, scene: e.target.value })}>
              <option value="main">Основная сцена</option>
              <option value="small">Малая сцена</option>
            </select>
          </label>
        </div>
        <div className={styles.grid3}>
          <label className={styles.field}>
            <span>Цена от, ₽</span>
            <input type="number" min={0} step={50} value={draft.min_price} onChange={(e) => setDraft({ ...draft, min_price: Number(e.target.value) })} />
          </label>
          <label className={styles.field}>
            <span>Цена до, ₽</span>
            <input type="number" min={0} step={50} value={draft.max_price} onChange={(e) => setDraft({ ...draft, max_price: Number(e.target.value) })} />
          </label>
          <label className={styles.field}>
            <span>Статус</span>
            <select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
              <option value="on_sale">В продаже</option>
              <option value="sold_out">Продано</option>
            </select>
          </label>
        </div>
        <label className={styles.field}>
          <span>Ссылка на покупку из билетной системы</span>
          <input
            type="url"
            value={draft.ticket_url}
            onChange={(e) => setDraft({ ...draft, ticket_url: e.target.value })}
            placeholder="https://widget.afisha.yandex.ru/…"
          />
        </label>
        <Button type="submit" variant="secondary" loading={saving}>
          <Icon name="plus" size={16} /> Добавить сеанс
        </Button>
      </form>
    </section>
  );
}
