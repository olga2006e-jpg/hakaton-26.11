import { useEffect, useMemo, useState, type FormEvent } from "react";
import { api } from "../../api/client";
import type { Performance, PerformanceInput, ShowWithPerformances } from "../../api/types";
import Button from "../../components/ui/Button";
import Icon from "../../components/ui/Icon";
import { confirmAction, haptic } from "../../telegram/webapp";
import { formatPrice, sceneLabel } from "../../utils/format";
import { copyText, showDeepLink } from "../../utils/links";
import { addDays, isPastParts, isValidDate, isValidTime, moscowParts, samePartsKey, toMoscowIso, type Parts } from "./schedule";
import styles from "./admin.module.css";

interface Props {
  shows: ShowWithPerformances[];
  initialShowId?: number | null;
  /** Выбранный спектакль хранит кабинет, чтобы выбор не сбрасывался при перезагрузке данных */
  onShowChange?: (id: number) => void;
  onChanged: () => void;
  onMessage: (text: string, tone: "ok" | "error") => void;
}

const STATUS: Record<string, string> = { on_sale: "В продаже", sold_out: "Продано", cancelled: "Отменён" };
const OPERATORS: { id: string; label: string; host?: RegExp }[] = [
  { id: "", label: "Не выбран" },
  { id: "yandex", label: "Яндекс Афиша", host: /afisha\.yandex/i },
  { id: "other", label: "Другой оператор" },
];

type Mode = "native" | "external";
interface Draft {
  date: string;
  time: string;
  scene: string;
  min_price: string;
  max_price: string;
  status: PerformanceInput["status"];
  ticket_url: string;
  salesMode: Mode; // пока только в интерфейсе: на сервере сохраняется лишь ticket_url
  operator: string;
}
type Editing = { kind: "new" } | { kind: "dup"; from: Performance } | { kind: "edit"; perf: Performance };

const guessOperator = (url: string) => (!url ? "" : OPERATORS.find((o) => o.host && o.host.test(url))?.id ?? "other");

function draftFor(e: Editing, last?: Performance): Draft {
  if (e.kind === "new") {
    const base = last ? moscowParts(last.starts_at) : { date: addDays(moscowParts(new Date()).date, 7), time: "19:00" };
    return { date: last ? addDays(base.date, 7) : base.date, time: base.time, scene: last?.scene ?? "main", min_price: String(last?.min_price ?? 1500), max_price: String(last?.max_price ?? 3500), status: "on_sale", ticket_url: "", salesMode: "native", operator: "" };
  }
  const p = e.kind === "dup" ? e.from : e.perf;
  const parts = moscowParts(p.starts_at);
  // Копия не наследует ссылку: ссылка принадлежит конкретному сеансу
  const url = e.kind === "dup" ? "" : p.ticket_url ?? "";
  return {
    date: e.kind === "dup" ? addDays(parts.date, 7) : parts.date,
    time: parts.time,
    scene: p.scene || "main",
    min_price: String(p.min_price ?? 0),
    max_price: String(p.max_price ?? 0),
    status: (e.kind === "dup" ? "on_sale" : p.status) as Draft["status"],
    ticket_url: url,
    salesMode: p.sales_mode ?? (url ? "external" : "native"),
    operator: p.operator || guessOperator(url),
  };
}

export type Errors = Partial<Record<"date" | "time" | "min_price" | "max_price" | "ticket_url", string>>;

/** Проверки до отправки; backend проверяет всё то же самое ещё раз (даты ISO, min ≤ max, безопасная ссылка) */
export function validateDraft(d: Draft, editing: Editing, siblings: Performance[]): { errors: Errors; warnings: string[] } {
  const errors: Errors = {};
  const warnings: string[] = [];
  if (!isValidDate(d.date)) errors.date = "Выберите дату.";
  if (!isValidTime(d.time)) errors.time = "Выберите время.";
  if (!errors.date && !errors.time) {
    const parts: Parts = { date: d.date, time: d.time };
    const orig = editing.kind === "edit" ? samePartsKey(moscowParts(editing.perf.starts_at)) : null;
    if (isPastParts(parts) && samePartsKey(parts) !== orig) errors.date = "Это время уже прошло. Выберите будущую дату.";
    const dup = siblings.find((p) => p.id !== (editing.kind === "edit" ? editing.perf.id : -1) && samePartsKey(moscowParts(p.starts_at)) === samePartsKey(parts));
    if (dup) errors.time = "На это время сеанс уже есть. Измените время или откройте существующий.";
  }
  const min = Number(d.min_price), max = Number(d.max_price);
  if (d.min_price.trim() === "" || !Number.isInteger(min) || min < 0) errors.min_price = "Целое число не меньше 0.";
  if (d.max_price.trim() === "" || !Number.isInteger(max) || max < 0) errors.max_price = "Целое число не меньше 0.";
  if (!errors.min_price && !errors.max_price && min > max) errors.max_price = "«До» не может быть меньше «От».";
  const url = d.ticket_url.trim();
  if (d.salesMode === "external" && !url) errors.ticket_url = "Для продажи через оператора укажите ссылку на этот сеанс.";
  if (url) {
    if (!/^https:\/\/[^\s/]+\S*$/.test(url)) errors.ticket_url = "Ссылка должна начинаться с https:// и не содержать пробелов.";
    else {
      const same = siblings.find((p) => p.id !== (editing.kind === "edit" ? editing.perf.id : -1) && (p.ticket_url ?? "").trim() === url);
      if (same) warnings.push(`Такая же ссылка уже указана у сеанса ${moscowParts(same.starts_at).date}. Ссылка должна вести на конкретный сеанс, а не на страницу спектакля.`);
    }
  }
  return { errors, warnings };
}

export default function SessionsPanel({ shows, initialShowId, onShowChange, onChanged, onMessage }: Props) {
  const [showId, setShowId] = useState<number | null>(initialShowId ?? shows[0]?.id ?? null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [compactBy, setCompactBy] = useState<Record<number, boolean>>({}); // «Компактный режим» для ссылки каждого сеанса
  const [linkBy, setLinkBy] = useState<Record<number, string>>({}); // последняя собранная ссылка (предпросмотр под сеансом)
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (initialShowId) setShowId(initialShowId);
  }, [initialShowId]);
  useEffect(() => {
    if (showId === null && shows.length) setShowId(shows[0].id);
  }, [shows, showId]);

  const show = shows.find((s) => s.id === showId);
  const all = useMemo(() => [...(show?.performances ?? [])].sort((a, b) => a.starts_at.localeCompare(b.starts_at)), [show]);
  const upcomingList = all.filter((p) => !isPastParts(moscowParts(p.starts_at)));
  const pastList = all.filter((p) => isPastParts(moscowParts(p.starts_at)));

  const open = (e: Editing) => {
    setEditing(e);
    setDraft(draftFor(e, e.kind === "new" ? all[all.length - 1] : undefined));
    setErrors({});
    setTouched(false);
  };
  const close = () => {
    setEditing(null);
    setDraft(null);
  };
  // Смена спектакля закрывает форму: черновик принадлежит конкретному спектаклю
  useEffect(close, [showId]);

  const result = useMemo(() => (draft && editing ? validateDraft(draft, editing, all) : { errors: {} as Errors, warnings: [] as string[] }), [draft, editing, all]);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft || !editing || !show) return;
    setTouched(true);
    setErrors(result.errors);
    if (Object.keys(result.errors).length) {
      haptic.notify("error");
      return;
    }
    const starts = toMoscowIso({ date: draft.date, time: draft.time });
    let ends_at: string | null = null;
    if (editing.kind === "edit" && editing.perf.ends_at) {
      // длительность сеанса сохраняем: если начало сдвинули, конец сдвигается на столько же
      const delta = new Date(starts).getTime() - new Date(editing.perf.starts_at).getTime();
      ends_at = new Date(new Date(editing.perf.ends_at).getTime() + delta).toISOString();
    }
    const body: PerformanceInput = {
      starts_at: starts,
      ends_at,
      scene: draft.scene,
      ticket_url: draft.ticket_url.trim(),
      min_price: Number(draft.min_price),
      max_price: Number(draft.max_price),
      status: draft.status,
      sales_mode: draft.salesMode,
      operator: draft.salesMode === "external" ? draft.operator : "",
    };
    if (saving) return; // повторное нажатие, пока идёт подтверждение или запрос
    setSaving(true);
    // Копия сеанса создаётся только после явной проверки даты и времени
    if (editing.kind === "dup") {
      const when = `${draft.date.split("-").reverse().join(".")} в ${draft.time}`;
      if (!(await confirmAction(`Создать копию сеанса на ${when}? Проверьте дату и время: это новый сеанс.`))) {
        setSaving(false);
        return;
      }
    }
    try {
      if (editing.kind === "edit") await api.admin.updatePerformance(editing.perf.id, body);
      else await api.admin.addPerformance(show.id, body);
      onMessage(editing.kind === "edit" ? "Сеанс сохранён" : editing.kind === "dup" ? "Копия сеанса создана" : "Сеанс добавлен", "ok");
      close();
      onChanged();
    } catch (err) {
      onMessage((err as Error).message, "error");
    } finally {
      setSaving(false);
    }
  };

  // Прямая ссылка на покупку ЭТОГО сеанса: сервер собирает её сам (имя бота и приложения из его настроек)
  const buildLink = async (p: Performance, compact: boolean) => {
    let link = "";
    try {
      link = (await api.admin.publications.draft(p.show_id, p.id, compact)).link;
    } catch {
      /* сервер без публикаций — запасной вариант ниже */
    }
    return link || showDeepLink(p.show_id, p.id, compact) || "";
  };
  const isCompact = (id: number) => compactBy[id] !== false; // по умолчанию включён
  const toggleCompact = async (p: Performance, v: boolean) => {
    setCompactBy((m) => ({ ...m, [p.id]: v }));
    if (linkBy[p.id]) {
      const l = await buildLink(p, v); // предпросмотр обновляется сразу
      setLinkBy((m) => ({ ...m, [p.id]: l }));
    }
  };
  const copyBuyLink = async (p: Performance) => {
    const link = await buildLink(p, isCompact(p.id));
    setLinkBy((m) => ({ ...m, [p.id]: link }));
    if (!link) return onMessage("Не указано имя бота: ссылку собрать нельзя (BOT_USERNAME на сервере).", "error");
    const ok = await copyText(link);
    onMessage(ok ? "Ссылка на покупку скопирована. Она сразу открывает выбор мест на этот сеанс." : "Не удалось скопировать — выделите ссылку вручную.", ok ? "ok" : "error");
  };

  const remove = async (p: Performance) => {
    const parts = moscowParts(p.starts_at);
    const ok = await confirmAction(`Удалить сеанс ${parts.date.split("-").reverse().join(".")} в ${parts.time}? Это нельзя отменить.`);
    if (!ok) return;
    try {
      await api.admin.deletePerformance(p.id);
      onMessage("Сеанс удалён", "ok");
      if (editing?.kind === "edit" && editing.perf.id === p.id) close();
      onChanged();
    } catch (err) {
      onMessage((err as Error).message, "error");
    }
  };

  if (shows.length === 0) return <p className={styles.hint}>Сначала создайте спектакль в разделе «Спектакли».</p>;

  const err = touched ? errors : {};
  const row = (p: Performance, past: boolean) => {
    const parts = moscowParts(p.starts_at);
    return (
      <li key={p.id} className={`${styles.session} ${past ? styles.past : ""}`} data-testid="session-row" data-perf={p.id}>
        <div className={styles.sessionHead}>
          <strong>
            {parts.date.split("-").reverse().join(".")} · {parts.time}
          </strong>
          <span className={`${styles.badge} ${p.status === "on_sale" ? styles.badgeOk : p.status === "cancelled" ? styles.badgeBad : ""}`}>{STATUS[p.status] ?? p.status}</span>
        </div>
        <p className={styles.sessionMeta}>
          {sceneLabel(p.scene)} · {p.min_price != null ? formatPrice(p.min_price) : "—"}–{p.max_price != null ? formatPrice(p.max_price) : "—"}
        </p>
        <p className={styles.sessionMeta}>
          {p.sales_mode === "external" ? `Продажа: у оператора${OPERATORS.find((o) => o.id === p.operator)?.id ? ` · ${OPERATORS.find((o) => o.id === p.operator)!.label}` : ""}` : "Продажа: в Telegram"}
        </p>
        <label className={styles.checkRow}>
          <input type="checkbox" checked={isCompact(p.id)} onChange={(e) => void toggleCompact(p, e.target.checked)} data-testid="s-compact" /> Компактный режим для ссылки
        </label>
        {linkBy[p.id] && <p className={styles.sessionMeta} data-testid="s-link-preview" style={{ wordBreak: "break-all" }}>{linkBy[p.id]}</p>}
        <div className={styles.sessionActions}>
          <button type="button" className={styles.tool} onClick={() => open({ kind: "edit", perf: p })} data-testid="s-edit">
            <Icon name="edit" size={16} /> Изменить
          </button>
          <button type="button" className={styles.tool} onClick={() => void copyBuyLink(p)} data-testid="s-copy-link">
            <Icon name="copy" size={16} /> Ссылка на покупку
          </button>
          <button type="button" className={styles.tool} onClick={() => open({ kind: "dup", from: p })} data-testid="s-dup">
            <Icon name="copy" size={16} /> Дублировать
          </button>
          <button type="button" className={`${styles.tool} ${styles.danger}`} onClick={() => remove(p)} data-testid="s-del">
            <Icon name="trash" size={16} /> Удалить
          </button>
        </div>
      </li>
    );
  };

  return (
    <div className={styles.sessions} data-testid="sessions-panel">
      <label className={styles.field}>
        <span>Спектакль</span>
        <select value={showId ?? ""} onChange={(e) => { setShowId(Number(e.target.value)); onShowChange?.(Number(e.target.value)); }} data-testid="s-show">
          {shows.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
      </label>

      {!editing && (
        <>
          {upcomingList.length === 0 && <p className={styles.hint}>Будущих сеансов нет — добавьте первый.</p>}
          <ul className={styles.sessionList}>{upcomingList.map((p) => row(p, false))}</ul>
          {pastList.length > 0 && (
            <details className={styles.pastBlock}>
              <summary>Прошедшие сеансы ({pastList.length})</summary>
              <ul className={styles.sessionList}>{pastList.map((p) => row(p, true))}</ul>
            </details>
          )}
          <Button block onClick={() => open({ kind: "new" })} data-testid="s-new">
            <Icon name="plus" size={16} /> Добавить сеанс
          </Button>
        </>
      )}

      {editing && draft && (
        <form className={styles.form} onSubmit={submit} noValidate data-testid="session-form">
          <h2 className={styles.formTitle}>{editing.kind === "edit" ? "Изменить сеанс" : editing.kind === "dup" ? "Копия сеанса" : "Новый сеанс"}</h2>
          {editing.kind === "dup" && <p className={styles.hint}>Дата перенесена на неделю вперёд. Ссылка оператора не копируется: она принадлежит конкретному сеансу.</p>}

          <div className={styles.grid2}>
            <label className={styles.field}>
              <span>Дата *</span>
              <input type="date" value={draft.date} onChange={(e) => set("date", e.target.value)} aria-invalid={!!err.date} data-testid="s-date" />
              {err.date && <em className={styles.fieldError} role="alert">{err.date}</em>}
            </label>
            <label className={styles.field}>
              <span>Время (МСК) *</span>
              <input type="time" step={300} value={draft.time} onChange={(e) => set("time", e.target.value)} aria-invalid={!!err.time} data-testid="s-time" />
              {err.time && <em className={styles.fieldError} role="alert">{err.time}</em>}
            </label>
          </div>
          <p className={styles.hint}>Время указывается по Москве — как в театре, независимо от часового пояса телефона.</p>

          <div className={styles.grid2}>
            <label className={styles.field}>
              <span>Сцена</span>
              <select value={draft.scene} onChange={(e) => set("scene", e.target.value)} data-testid="s-scene">
                <option value="main">Основная сцена</option>
                <option value="small">Малая сцена</option>
              </select>
            </label>
            <label className={styles.field}>
              <span>Статус продажи</span>
              <select value={draft.status} onChange={(e) => set("status", e.target.value as Draft["status"])} data-testid="s-status">
                <option value="on_sale">В продаже</option>
                <option value="sold_out">Продано</option>
                <option value="cancelled">Отменён</option>
              </select>
            </label>
          </div>

          <div className={styles.grid2}>
            <label className={styles.field}>
              <span>Цена от, ₽</span>
              <input type="number" inputMode="numeric" min={0} step={50} value={draft.min_price} onChange={(e) => set("min_price", e.target.value)} aria-invalid={!!err.min_price} data-testid="s-min" />
              {err.min_price && <em className={styles.fieldError} role="alert">{err.min_price}</em>}
            </label>
            <label className={styles.field}>
              <span>Цена до, ₽</span>
              <input type="number" inputMode="numeric" min={0} step={50} value={draft.max_price} onChange={(e) => set("max_price", e.target.value)} aria-invalid={!!err.max_price} data-testid="s-max" />
              {err.max_price && <em className={styles.fieldError} role="alert">{err.max_price}</em>}
            </label>
          </div>

          {/* ---------- Продажа билетов: пока только настройка и наглядное представление ---------- */}
          <fieldset className={styles.sales} data-testid="sales">
            <legend>Продажа билетов</legend>
            <div className={styles.modeCards} role="radiogroup" aria-label="Режим продажи">
              <button type="button" role="radio" aria-checked={draft.salesMode === "native"} className={styles.modeCard} onClick={() => set("salesMode", "native")} data-testid="mode-native">
                <span className={styles.modeDot} aria-hidden="true" />
                <span className={styles.modeText}>
                  <strong>Покупка в Telegram</strong>
                  <span>Места и оплата внутри приложения</span>
                </span>
              </button>
              <button type="button" role="radio" aria-checked={draft.salesMode === "external"} className={styles.modeCard} onClick={() => set("salesMode", "external")} data-testid="mode-external">
                <span className={styles.modeDot} aria-hidden="true" />
                <span className={styles.modeText}>
                  <strong>Внешний оператор</strong>
                  <span>Ссылка на покупку у билетного оператора</span>
                </span>
              </button>
            </div>
            <p className={styles.notice} role="note" data-testid="sales-note">
              Режим сохраняется на сервере. «Покупка в Telegram» — места и оплата внутри приложения. «Внешний оператор» — зрители увидят кнопку «Купить у оператора» и перейдут по ссылке этого сеанса; переход происходит только по нажатию.
            </p>

            {draft.salesMode === "external" ? (
              <>
                <label className={styles.field}>
                  <span>Оператор (необязательно)</span>
                  <select value={draft.operator} onChange={(e) => set("operator", e.target.value)} data-testid="s-operator">
                    {OPERATORS.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={styles.field}>
                  <span>Ссылка на этот сеанс</span>
                  <input type="url" inputMode="url" autoCapitalize="none" spellCheck={false} value={draft.ticket_url} onChange={(e) => set("ticket_url", e.target.value)} placeholder="https://…/event/12345" aria-invalid={!!err.ticket_url} data-testid="s-url" />
                  {err.ticket_url && <em className={styles.fieldError} role="alert">{err.ticket_url}</em>}
                  <small className={styles.hint}>Ссылка должна вести именно на этот сеанс (дата и время), а не на страницу всего спектакля.</small>
                </label>
                {result.warnings.map((w) => (
                  <p key={w} className={styles.warn} role="status" data-testid="url-warning">
                    {w}
                  </p>
                ))}
              </>
            ) : (
              <details className={styles.urlAlt}>
                <summary>Запасная ссылка оператора (необязательно)</summary>
                <label className={styles.field}>
                  <input type="url" inputMode="url" autoCapitalize="none" spellCheck={false} value={draft.ticket_url} onChange={(e) => set("ticket_url", e.target.value)} placeholder="https://…/event/12345" aria-label="Ссылка на этот сеанс" aria-invalid={!!err.ticket_url} data-testid="s-url" />
                  {err.ticket_url && <em className={styles.fieldError} role="alert">{err.ticket_url}</em>}
                </label>
              </details>
            )}
          </fieldset>

          <div className={styles.formActions}>
            <Button type="submit" loading={saving} data-testid="s-save">
              {editing.kind === "edit" ? "Сохранить" : "Добавить сеанс"}
            </Button>
            <Button type="button" variant="secondary" onClick={close}>
              Отмена
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
