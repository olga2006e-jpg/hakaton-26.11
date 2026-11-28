import { useRef, useState } from "react";
import { ApiError, api } from "../../api/client";
import Icon from "../../components/ui/Icon";
import { isValidPosterUrl, resolvePosterUrl } from "../../utils/posters";
import styles from "./admin.module.css";

const TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX = 10 * 1024 * 1024;

/** Галерея спектакля: несколько фото, загрузка с устройства (можно выбрать сразу несколько) или ссылкой, убрать любое. */
export default function GalleryField({ value, onChange }: { value: string[]; onChange: (urls: string[]) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<{ done: number; total: number; part: number } | null>(null);
  const [error, setError] = useState("");
  const [url, setUrl] = useState("");
  const [urlError, setUrlError] = useState("");

  const upload = async (files: File[]) => {
    setError("");
    const added: string[] = [];
    const problems: string[] = [];
    for (const [i, f] of files.entries()) {
      if (!TYPES.includes(f.type)) {
        problems.push(`«${f.name.slice(0, 30)}»: нужен JPEG, PNG или WebP`);
        continue;
      }
      if (f.size > MAX) {
        problems.push(`«${f.name.slice(0, 30)}»: больше 10 МБ`);
        continue;
      }
      setBusy({ done: i, total: files.length, part: 0 });
      try {
        const r = await api.admin.uploadMedia(f, (p) => setBusy({ done: i, total: files.length, part: p }));
        added.push(r.url);
      } catch (e) {
        problems.push(e instanceof ApiError && (e.status === 404 || e.status === 405) ? "загрузка файлов на сервере пока не подключена — добавьте фото ссылкой" : `«${f.name.slice(0, 30)}»: ${(e as Error).message}`);
        if (e instanceof ApiError && (e.status === 404 || e.status === 405)) break;
      }
    }
    if (added.length) onChange([...value, ...added]);
    setBusy(null);
    if (problems.length) setError(problems.join("; "));
    if (inputRef.current) inputRef.current.value = "";
  };

  const addUrl = () => {
    const u = url.trim();
    if (!u) return;
    if (!isValidPosterUrl(u)) return setUrlError("Укажите адрес https://… или путь вида /posters/photo.jpg");
    onChange([...value, u]);
    setUrl("");
    setUrlError("");
  };

  return (
    <div className={styles.media} data-testid="gallery-field">
      <span className={styles.mediaLabel}>Галерея (фотографии)</span>
      {value.length === 0 ? (
        <div className={styles.mediaEmpty}>Фотографий пока нет</div>
      ) : (
        <ul className={styles.galleryGrid}>
          {value.map((g, i) => (
            <li key={`${g}-${i}`}>
              <img src={resolvePosterUrl(g)} alt={`Фото ${i + 1}`} loading="lazy" />
              <button type="button" className={styles.galleryRemove} aria-label={`Убрать фото ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))} data-testid="gallery-remove">
                <Icon name="close" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {busy ? (
        <div className={styles.progressRow}>
          <div className={styles.progress} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(((busy.done + busy.part) / busy.total) * 100)}>
            <div style={{ width: `${Math.round(((busy.done + busy.part) / busy.total) * 100)}%` }} />
          </div>
          <span className={styles.progressText}>
            {busy.done + 1}/{busy.total}
          </span>
        </div>
      ) : (
        <div className={styles.mediaActions}>
          <input ref={inputRef} type="file" hidden multiple accept={TYPES.join(",")} data-testid="gallery-file" onChange={(e) => e.target.files?.length && void upload([...e.target.files])} />
          <button type="button" className={styles.tool} onClick={() => inputRef.current?.click()} data-testid="gallery-pick">
            <Icon name="plus" size={16} /> Добавить фото
          </button>
        </div>
      )}
      {error && (
        <p className={styles.fieldError} role="alert" data-testid="gallery-error">
          {error}
        </p>
      )}
      <details className={styles.urlAlt}>
        <summary>Добавить фото ссылкой</summary>
        <div className={styles.urlRow}>
          <input type="text" inputMode="url" autoCapitalize="none" spellCheck={false} value={url} placeholder="https://… или /photos/1.jpg" aria-label="Адрес фотографии" onChange={(e) => { setUrl(e.target.value); setUrlError(""); }} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addUrl())} />
          <button type="button" className={styles.tool} onClick={addUrl}>
            Добавить
          </button>
        </div>
        {urlError && <p className={styles.fieldError} role="alert">{urlError}</p>}
      </details>
    </div>
  );
}
