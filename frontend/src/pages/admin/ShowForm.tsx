import SaveStatus, { type SaveState } from "./SaveStatus";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import type { ShowInput } from "../../api/types";
import Button from "../../components/ui/Button";
import { isValidPosterUrl } from "../../utils/posters";
import { useEffect } from "react";
import { castToText, textToCast } from "./adminUtils";
import CreditsField from "./CreditsField";
import GalleryField from "./GalleryField";
import MediaField from "./MediaField";
import styles from "./admin.module.css";

interface Props {
  initial: ShowInput;
  submitLabel: string;
  saving: boolean;
  onSubmit: (data: ShowInput) => Promise<boolean> | void;
  onDirtyChange?: (dirty: boolean) => void;
  onCancel: () => void;
  /** Какую группу открыть сразу ("media" — из раздела «Медиа») */
  openGroup?: "basic" | "description" | "credits" | "cast" | "media";
  /** Кнопка перехода к сеансам этого спектакля (только у существующего спектакля) */
  onSessions?: () => void;
}

const AGES = [0, 6, 12, 16, 18, 5];

/** Форма спектакля. Простые поля + состав текстом, без программиста. */
export default function ShowForm({ initial, submitLabel, saving, onSubmit, onDirtyChange, onCancel, openGroup = "basic", onSessions }: Props) {
  const [saveState, setSaveState] = useState<SaveState>("clean");
  const [form, setForm] = useState<ShowInput>(initial);
  const [castText, setCastText] = useState(castToText(initial.cast));

  // Одна функция на все поля: name="title" → form.title
  const onField = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    const parsed =
      type === "checkbox" ? (e.target as HTMLInputElement).checked : type === "number" ? Number(value) : value;
    setForm((f) => ({ ...f, [name]: name === "age_rating" ? Number(value) : parsed }));
  };

  const mediaRef = useRef<HTMLDetailsElement>(null);
  const [formError, setFormError] = useState("");
  useEffect(() => {
    if (openGroup === "media") mediaRef.current?.scrollIntoView({ block: "start" });
  }, [openGroup]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isValidPosterUrl(form.poster_url)) {
      setFormError("Афиша: укажите адрес https://… или путь к файлу, например /posters/photo.jpg");
      mediaRef.current?.setAttribute("open", "");
      return;
    }
    const credits = (form.credits ?? []).filter((c) => c.role.trim() || c.name.trim() || (c.note ?? "").trim());
    if (credits.some((c) => !c.role.trim() || !c.name.trim())) {
      setFormError("Постановочная группа: у каждой строки нужны должность и имя (или удалите пустую строку).");
      e.currentTarget.querySelector<HTMLDetailsElement>("[data-testid=group-credits]")?.setAttribute("open", "");
      return;
    }
    setFormError("");
    const ok = await onSubmit({ ...form, title: form.title.trim(), cast: textToCast(castText), gallery: form.gallery.filter((g) => g.trim()), credits: credits.map((c) => ({ role: c.role.trim(), name: c.name.trim(), note: c.note?.trim() || null, photo_url: c.photo_url || null })) });
    if (ok === false) setSaveState("error");
    else {
      setSaveState("saved");
      onDirtyChange?.(false);
    }
  };

  return (
    <form
      className={styles.form}
      onSubmit={submit}
      noValidate
      onChangeCapture={() => {
        setSaveState("dirty");
        onDirtyChange?.(true);
      }}
    >
      {/* ---------- 1. Основное ---------- */}
      <details className={styles.group} open={openGroup === "basic" || undefined}>
        <summary>Основное</summary>
        <div className={styles.groupBody}>
          <label className={styles.field}>
            <span>Название *</span>
            <input name="title" value={form.title} onChange={onField} required maxLength={120} data-testid="f-title" />
          </label>
          <label className={styles.field}>
            <span>Подзаголовок</span>
            <input name="short_description" value={form.short_description} onChange={onField} placeholder="Драма в двух действиях" />
          </label>
          <div className={styles.grid3}>
            <label className={styles.field}>
              <span>Жанр</span>
              <input name="genre" value={form.genre} onChange={onField} />
            </label>
            <label className={styles.field}>
              <span>Возраст</span>
              <select name="age_rating" value={form.age_rating} onChange={onField}>
                {[...new Set([...AGES, form.age_rating])].sort((a, b) => a - b).map((a) => (
                  <option key={a} value={a}>
                    {a}+
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.field}>
              <span>Минут</span>
              <input name="duration_minutes" type="number" inputMode="numeric" min={10} max={600} value={form.duration_minutes} onChange={onField} />
            </label>
          </div>
          <fieldset className={styles.checks}>
            <legend>Отметки на афише</legend>
            <label><input type="checkbox" name="is_premiere" checked={form.is_premiere} onChange={onField} /> Премьера</label>
            <label><input type="checkbox" name="is_world_premiere" checked={form.is_world_premiere} onChange={onField} /> Мировая премьера</label>
            <label><input type="checkbox" name="is_hit" checked={form.is_hit} onChange={onField} /> Хит театра</label>
            <label><input type="checkbox" name="is_family" checked={form.is_family} onChange={onField} /> Для всей семьи</label>
            <label><input type="checkbox" name="is_active" checked={form.is_active} onChange={onField} /> Показывать на витрине</label>
          </fieldset>
        </div>
      </details>

      {/* ---------- 2. Описание ---------- */}
      <details className={styles.group} open={openGroup === "description" || undefined}>
        <summary>Описание</summary>
        <div className={styles.groupBody}>
          <label className={styles.field}>
            <span>Текст (абзацы — через пустую строку)</span>
            <textarea name="description" value={form.description} onChange={onField} rows={8} />
          </label>
          <label className={styles.field}>
            <span>Источник сведений (необязательно)</span>
            <input name="source_note" value={form.source_note ?? ""} onChange={onField} placeholder="Например: сайт театра" />
          </label>
        </div>
      </details>

      {/* ---------- 3. Постановочная группа ---------- */}
      <details className={styles.group} open={openGroup === "credits" || undefined} data-testid="group-credits">
        <summary>Постановочная группа</summary>
        <div className={styles.groupBody}>
          <label className={styles.field}>
            <span>Автор</span>
            <input name="author" value={form.author} onChange={onField} />
          </label>
          <label className={styles.field}>
            <span>Режиссёр</span>
            <input name="director" value={form.director} onChange={onField} />
          </label>
          <CreditsField value={form.credits ?? []} onChange={(c) => setForm((f) => ({ ...f, credits: c }))} />
        </div>
      </details>

      {/* ---------- 4. Состав ---------- */}
      <details className={styles.group} open={openGroup === "cast" || undefined}>
        <summary>Состав</summary>
        <div className={styles.groupBody}>
          <label className={styles.field}>
            <span>По строке: «Роль — Актёр»</span>
            <textarea value={castText} onChange={(e) => setCastText(e.target.value)} rows={5} placeholder={"Анна Каренина — Мария Волкова\nВронский — Олег Парменов"} />
          </label>
        </div>
      </details>

      {/* ---------- 5. Медиа ---------- */}
      <details className={styles.group} ref={mediaRef} open={openGroup === "media" || undefined} data-testid="group-media">
        <summary>Медиа</summary>
        <div className={styles.groupBody}>
          <MediaField kind="image" label="Афиша" value={form.poster_url} onChange={(u) => setForm((f) => ({ ...f, poster_url: u }))} testid="m-poster" hint="Показывается в афише и на экране спектакля в родных пропорциях, без обрезки. Подойдёт вертикальный постер." />
          <GalleryField value={form.gallery} onChange={(g) => setForm((f) => ({ ...f, gallery: g }))} />
          <MediaField kind="video" label="Ролик для историй" value={form.trailer_url ?? ""} onChange={(u) => setForm((f) => ({ ...f, trailer_url: u }))} testid="m-video" hint="Необязательно. Без ролика в истории показывается афиша. Ролик идёт без звука." />
        </div>
      </details>

      {formError && (
        <p className={styles.fieldError} role="alert">
          {formError}
        </p>
      )}
      <SaveStatus state={saving ? "saving" : saveState} />
      <div className={styles.formActions}>
        <Button type="submit" loading={saving} busyLabel="Сохраняем…" disabled={!form.title.trim() || saving} data-testid="save-show">
          {submitLabel}
        </Button>
        {onSessions && (
          <Button type="button" variant="secondary" onClick={onSessions} data-testid="to-sessions">
            Сеансы
          </Button>
        )}
        <Button type="button" variant="secondary" onClick={onCancel}>
          Отмена
        </Button>
      </div>
    </form>
  );
}
