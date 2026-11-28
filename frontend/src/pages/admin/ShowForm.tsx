import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import type { ShowInput } from "../../api/types";
import Button from "../../components/ui/Button";
import { isValidPosterUrl } from "../../utils/posters";
import { castToText, textToCast } from "./adminUtils";
import PosterPreview from "./PosterPreview";
import styles from "./admin.module.css";

interface Props {
  initial: ShowInput;
  submitLabel: string;
  saving: boolean;
  onSubmit: (data: ShowInput) => void;
  onCancel: () => void;
}

const AGES = [0, 6, 12, 16, 18, 5];

/** Форма спектакля. Простые поля + состав текстом, без программиста. */
export default function ShowForm({ initial, submitLabel, saving, onSubmit, onCancel }: Props) {
  const [form, setForm] = useState<ShowInput>(initial);
  const [castText, setCastText] = useState(castToText(initial.cast));

  // Одна функция на все поля: name="title" → form.title
  const onField = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    const parsed =
      type === "checkbox" ? (e.target as HTMLInputElement).checked : type === "number" ? Number(value) : value;
    setForm((f) => ({ ...f, [name]: name === "age_rating" ? Number(value) : parsed }));
  };

  const posterRef = useRef<HTMLInputElement>(null);
  const [posterError, setPosterError] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!isValidPosterUrl(form.poster_url)) {
      setPosterError("Укажите адрес https://… или путь к файлу, например /posters/photo.jpg");
      posterRef.current?.focus();
      return;
    }
    onSubmit({ ...form, title: form.title.trim(), cast: textToCast(castText) });
  };

  return (
    <form className={styles.form} onSubmit={submit}>
      <label className={styles.field}>
        <span>Название *</span>
        <input name="title" value={form.title} onChange={onField} required maxLength={120} />
      </label>

      <label className={styles.field}>
        <span>Подзаголовок</span>
        <input name="short_description" value={form.short_description} onChange={onField} placeholder="Драма в двух действиях" />
      </label>

      <label className={styles.field}>
        <span>Описание (абзацы — через пустую строку)</span>
        <textarea name="description" value={form.description} onChange={onField} rows={6} />
      </label>

      <label className={styles.field}>
        <span>Ссылка на афишу (картинка)</span>
        <input
          ref={posterRef}
          name="poster_url"
          type="text"
          inputMode="url"
          autoCapitalize="none"
          spellCheck={false}
          value={form.poster_url}
          onChange={(e) => {
            setPosterError("");
            onField(e);
          }}
          placeholder="https://… или /posters/photo.jpg"
          aria-invalid={!!posterError}
          aria-describedby="poster-hint"
        />
      </label>
      {posterError && (
        <p className={styles.fieldError} role="alert">
          {posterError}
        </p>
      )}
      <p id="poster-hint" className={styles.hint}>
        Полный адрес или путь к файлу в папке public (например, /posters/photo.jpg). Лучше всего подходят горизонтальные
        фото 4:3 — лишнее обрезается по центру.
      </p>
      {form.poster_url.trim() && isValidPosterUrl(form.poster_url) && (
        <PosterPreview src={form.poster_url} title={form.title} />
      )}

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
          <input name="duration_minutes" type="number" min={10} max={600} value={form.duration_minutes} onChange={onField} />
        </label>
      </div>

      <div className={styles.grid2}>
        <label className={styles.field}>
          <span>Автор</span>
          <input name="author" value={form.author} onChange={onField} />
        </label>
        <label className={styles.field}>
          <span>Режиссёр</span>
          <input name="director" value={form.director} onChange={onField} />
        </label>
      </div>

      <label className={styles.field}>
        <span>Состав — по строке: «Роль — Актёр»</span>
        <textarea
          value={castText}
          onChange={(e) => setCastText(e.target.value)}
          rows={4}
          placeholder={"Анна Каренина — Мария Волкова\nВронский — Олег Парменов"}
        />
      </label>

      <fieldset className={styles.checks}>
        <legend>Отметки на афише</legend>
        <label><input type="checkbox" name="is_premiere" checked={form.is_premiere} onChange={onField} /> Премьера</label>
        <label><input type="checkbox" name="is_world_premiere" checked={form.is_world_premiere} onChange={onField} /> Мировая премьера</label>
        <label><input type="checkbox" name="is_hit" checked={form.is_hit} onChange={onField} /> Хит театра</label>
        <label><input type="checkbox" name="is_family" checked={form.is_family} onChange={onField} /> Для всей семьи</label>
        <label><input type="checkbox" name="is_active" checked={form.is_active} onChange={onField} /> Показывать на витрине</label>
      </fieldset>

      <div className={styles.formActions}>
        <Button type="submit" loading={saving} disabled={!form.title.trim()}>
          {submitLabel}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          Назад к списку
        </Button>
      </div>
    </form>
  );
}
