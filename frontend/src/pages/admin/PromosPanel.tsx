import { useState, type FormEvent } from "react";
import { ApiError, api } from "../../api/client";
import type { PromoAdmin, PromoInput, ShowWithPerformances } from "../../api/types";
import Button from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/States";
import Icon from "../../components/ui/Icon";
import { useAsync } from "../../hooks/useAsync";
import { confirmAction, haptic } from "../../telegram/webapp";
import { formatPrice } from "../../utils/format";
import { moscowParts } from "./schedule";
import styles from "./admin.module.css";

interface Draft {
  id: number | null;
  code: string;
  kind: "percent" | "fixed";
  value: string; // проценты или рубли
  starts: string; // YYYY-MM-DD
  expires: string;
  max_uses: string;
  per_user: string;
  min_order: string; // рубли
  show_ids: number[];
  is_active: boolean;
}

const EMPTY: Draft = { id: null, code: "", kind: "percent", value: "10", starts: "", expires: "", max_uses: "", per_user: "", min_order: "", show_ids: [], is_active: true };
const toDraft = (p: PromoAdmin): Draft => ({
  id: p.id, code: p.code, kind: p.kind, value: String(p.kind === "fixed" ? p.value / 100 : p.value),
  starts: p.starts_at ? moscowParts(p.starts_at).date : "", expires: p.expires_at ? moscowParts(p.expires_at).date : "",
  max_uses: p.max_uses?.toString() ?? "", per_user: p.max_uses_per_user?.toString() ?? "", min_order: p.min_order_minor ? String(p.min_order_minor / 100) : "",
  show_ids: p.show_ids, is_active: p.is_active,
});

export function toPromoInput(d: Draft): { body?: PromoInput; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const code = d.code.trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,32}$/.test(code)) errors.code = "3–32 символа: латинские буквы, цифры, «-» и «_».";
  const v = Number(d.value);
  if (!Number.isFinite(v) || d.value.trim() === "") errors.value = "Укажите размер скидки.";
  else if (d.kind === "percent" && (!Number.isInteger(v) || v < 1 || v > 100)) errors.value = "Процент — целое число от 1 до 100.";
  else if (d.kind === "fixed" && (v < 1 || Math.round(v * 100) !== v * 100)) errors.value = "Сумма — не меньше 1 ₽, не больше двух знаков после запятой.";
  const int = (s: string) => (s.trim() === "" ? null : Number(s));
  const maxUses = int(d.max_uses), perUser = int(d.per_user);
  if (maxUses !== null && (!Number.isInteger(maxUses) || maxUses < 1)) errors.max_uses = "Целое число не меньше 1 или пусто.";
  if (perUser !== null && (!Number.isInteger(perUser) || perUser < 1)) errors.per_user = "Целое число не меньше 1 или пусто.";
  const minOrder = d.min_order.trim() === "" ? 0 : Number(d.min_order);
  if (!Number.isFinite(minOrder) || minOrder < 0) errors.min_order = "Сумма не меньше 0.";
  if (d.starts && d.expires && d.expires < d.starts) errors.expires = "Окончание раньше начала.";
  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    body: {
      code, kind: d.kind, value: d.kind === "fixed" ? Math.round(v * 100) : v,
      starts_at: d.starts ? `${d.starts}T00:00:00+03:00` : null, expires_at: d.expires ? `${d.expires}T23:59:00+03:00` : null,
      max_uses: maxUses, max_uses_per_user: perUser, min_order_minor: Math.round(minOrder * 100), show_ids: d.show_ids, is_active: d.is_active,
    },
  };
}

const describe = (p: PromoAdmin) => (p.kind === "percent" ? `−${p.value}%` : `−${formatPrice(p.value / 100)}`);

export default function PromosPanel({ shows, onMessage }: { shows: ShowWithPerformances[]; onMessage: (t: string, tone: "ok" | "error") => void }) {
  const list = useAsync(() => api.admin.getPromos(), []);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  if (list.error instanceof ApiError && (list.error.status === 404 || list.error.status === 405))
    return <EmptyState icon="ticket" title="Промокоды" text="Сервер пока не поддерживает промокоды. Раздел заработает после обновления сервера." />;

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    const r = toPromoInput(draft);
    setErrors(r.errors);
    if (!r.body) return haptic.notify("error");
    setSaving(true);
    try {
      await api.admin.savePromo(draft.id, r.body);
      onMessage(draft.id ? "Промокод сохранён" : "Промокод создан", "ok");
      setDraft(null);
      list.reload();
    } catch (err) {
      onMessage((err as Error).message, "error");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (p: PromoAdmin) => {
    if (!(await confirmAction(`Удалить промокод ${p.code}? Уже оплаченные заказы не изменятся.`))) return;
    try {
      await api.admin.deletePromo(p.id);
      onMessage("Промокод удалён", "ok");
      list.reload();
    } catch (err) {
      onMessage((err as Error).message, "error");
    }
  };

  if (draft) {
    return (
      <form className={styles.form} onSubmit={save} noValidate data-testid="promo-form">
        <h2 className={styles.formTitle}>{draft.id ? "Изменить промокод" : "Новый промокод"}</h2>
        <label className={styles.field}>
          <span>Код</span>
          <input value={draft.code} onChange={(e) => set("code", e.target.value.toUpperCase())} autoCapitalize="characters" spellCheck={false} maxLength={32} aria-invalid={!!errors.code} data-testid="p-code" />
          {errors.code && <em className={styles.fieldError} role="alert">{errors.code}</em>}
        </label>
        <div className={styles.grid2}>
          <label className={styles.field}>
            <span>Тип скидки</span>
            <select value={draft.kind} onChange={(e) => set("kind", e.target.value as Draft["kind"])} data-testid="p-kind">
              <option value="percent">Процент</option>
              <option value="fixed">Сумма, ₽</option>
            </select>
          </label>
          <label className={styles.field}>
            <span>{draft.kind === "percent" ? "Скидка, %" : "Скидка, ₽"}</span>
            <input type="number" inputMode="decimal" min={1} value={draft.value} onChange={(e) => set("value", e.target.value)} aria-invalid={!!errors.value} data-testid="p-value" />
            {errors.value && <em className={styles.fieldError} role="alert">{errors.value}</em>}
          </label>
        </div>
        <div className={styles.grid2}>
          <label className={styles.field}>
            <span>Действует с</span>
            <input type="date" value={draft.starts} onChange={(e) => set("starts", e.target.value)} data-testid="p-starts" />
          </label>
          <label className={styles.field}>
            <span>Действует по</span>
            <input type="date" value={draft.expires} onChange={(e) => set("expires", e.target.value)} aria-invalid={!!errors.expires} data-testid="p-expires" />
            {errors.expires && <em className={styles.fieldError} role="alert">{errors.expires}</em>}
          </label>
        </div>
        <div className={styles.grid3}>
          <label className={styles.field}>
            <span>Всего раз</span>
            <input type="number" inputMode="numeric" min={1} value={draft.max_uses} onChange={(e) => set("max_uses", e.target.value)} placeholder="без лимита" aria-invalid={!!errors.max_uses} data-testid="p-max" />
            {errors.max_uses && <em className={styles.fieldError} role="alert">{errors.max_uses}</em>}
          </label>
          <label className={styles.field}>
            <span>На человека</span>
            <input type="number" inputMode="numeric" min={1} value={draft.per_user} onChange={(e) => set("per_user", e.target.value)} placeholder="без лимита" aria-invalid={!!errors.per_user} />
            {errors.per_user && <em className={styles.fieldError} role="alert">{errors.per_user}</em>}
          </label>
          <label className={styles.field}>
            <span>Заказ от, ₽</span>
            <input type="number" inputMode="numeric" min={0} value={draft.min_order} onChange={(e) => set("min_order", e.target.value)} placeholder="любой" aria-invalid={!!errors.min_order} />
            {errors.min_order && <em className={styles.fieldError} role="alert">{errors.min_order}</em>}
          </label>
        </div>
        <fieldset className={styles.checks}>
          <legend>Для каких спектаклей (ничего не выбрано — для всех)</legend>
          {shows.map((s) => (
            <label key={s.id}>
              <input type="checkbox" checked={draft.show_ids.includes(s.id)} onChange={(e) => set("show_ids", e.target.checked ? [...draft.show_ids, s.id] : draft.show_ids.filter((x) => x !== s.id))} /> {s.title}
            </label>
          ))}
        </fieldset>
        <label className={styles.checkRow}>
          <input type="checkbox" checked={draft.is_active} onChange={(e) => set("is_active", e.target.checked)} /> Промокод действует
        </label>
        <p className={styles.hint}>Скидку считает сервер при проверке и при создании заказа; размер скидки приложение не вычисляет.</p>
        <div className={styles.formActions}>
          <Button type="submit" loading={saving} data-testid="p-save">Сохранить</Button>
          <Button type="button" variant="secondary" onClick={() => setDraft(null)}>Отмена</Button>
        </div>
      </form>
    );
  }

  return (
    <div className={styles.stack} data-testid="promos-panel">
      <Button block onClick={() => { setErrors({}); setDraft({ ...EMPTY }); }} data-testid="p-new">
        <Icon name="plus" size={16} /> Новый промокод
      </Button>
      {list.data?.length === 0 && <p className={styles.hint}>Промокодов пока нет.</p>}
      <ul className={styles.sessionList}>
        {(list.data ?? []).map((p) => (
          <li key={p.id} className={`${styles.session} ${p.is_active ? "" : styles.past}`} data-testid="promo-row">
            <div className={styles.sessionHead}>
              <strong>{p.code}</strong>
              <span className={`${styles.badge} ${p.is_active ? styles.badgeOk : ""}`}>{p.is_active ? "Действует" : "Отключён"}</span>
            </div>
            <p className={styles.sessionMeta}>
              {describe(p)} · использован {p.used_count}{p.max_uses ? ` из ${p.max_uses}` : ""} раз
            </p>
            <p className={styles.sessionMeta}>
              {p.starts_at || p.expires_at ? `${p.starts_at ? "с " + moscowParts(p.starts_at).date.split("-").reverse().join(".") : ""} ${p.expires_at ? "по " + moscowParts(p.expires_at).date.split("-").reverse().join(".") : ""}`.trim() : "Без срока"}
              {p.show_ids.length ? ` · спектаклей: ${p.show_ids.length}` : " · все спектакли"}
            </p>
            <div className={styles.sessionActions}>
              <button type="button" className={styles.tool} onClick={() => { setErrors({}); setDraft(toDraft(p)); }} data-testid="p-edit">
                <Icon name="edit" size={16} /> Изменить
              </button>
              <button type="button" className={`${styles.tool} ${styles.danger}`} onClick={() => remove(p)} data-testid="p-del">
                <Icon name="trash" size={16} /> Удалить
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
