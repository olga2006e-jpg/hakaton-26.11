import { useEffect, useRef, useState } from "react";
import { ApiError, api } from "../../api/client";
import Icon from "../../components/ui/Icon";
import { isValidPosterUrl, resolvePosterUrl } from "../../utils/posters";
import styles from "./admin.module.css";

// Ограничения совпадают с серверными (backend: JPEG/PNG/WebP до 10 МБ, MP4/WebM до 60 МБ); сервер проверяет их заново
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const VIDEO_TYPES = ["video/mp4", "video/webm"];
const MAX_IMAGE = 10 * 1024 * 1024;
const MAX_VIDEO = 60 * 1024 * 1024;

export function isValidVideoUrl(raw: string): boolean {
  const u = raw.trim();
  if (!u) return true;
  return (/^https:\/\/[^\s/]+\S*\.(mp4|webm)(\?\S*)?$/i.test(u)) || /^\/media\/[0-9a-f]{32}\.(mp4|webm)$/.test(u);
}

const mb = (n: number) => `${Math.round(n / 1024 / 1024)} МБ`;

interface Props {
  kind: "image" | "video";
  label: string;
  value: string;
  onChange: (url: string) => void;
  hint?: string;
  testid: string;
}

/**
 * Поле медиа: загрузка с телефона (библиотека фото / выбор файла) с прогрессом, предпросмотр до сохранения,
 * «Заменить» и «Убрать», ошибки с повтором. Ссылка по адресу — запасной вариант в сворачиваемом блоке.
 * Загруженный файл попадает в спектакль только после «Сохранить» всей формы.
 */
export default function MediaField({ kind, label, value, onChange, hint, testid }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [failedFile, setFailedFile] = useState<File | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [urlText, setUrlText] = useState(value);
  const [urlError, setUrlError] = useState("");
  const abort = useRef<AbortController | null>(null);

  useEffect(() => setUrlText(value), [value]);
  useEffect(() => () => abort.current?.abort(), []);

  const types = kind === "image" ? IMAGE_TYPES : VIDEO_TYPES;
  const max = kind === "image" ? MAX_IMAGE : MAX_VIDEO;
  const uploading = progress !== null;

  const start = async (file: File) => {
    setError("");
    setFailedFile(null);
    if (!types.includes(file.type)) {
      setError(
        kind === "image"
          ? "Подойдут JPEG, PNG и WebP. Фото HEIC сначала сохраните как JPEG (в «Фото» → «Поделиться» → «Сохранить как JPEG»)."
          : "Подойдут видео MP4 и WebM. Ролики .mov с iPhone сначала переведите в MP4.",
      );
      return;
    }
    if (file.size > max) {
      setError(`Файл слишком большой: ${mb(file.size)}. Максимум — ${mb(max)}.`);
      return;
    }
    const ctl = new AbortController();
    abort.current = ctl;
    setProgress(0);
    try {
      const res = await api.admin.uploadMedia(file, setProgress, ctl.signal);
      onChange(res.url);
    } catch (e) {
      if (e instanceof ApiError && e.status === -1) {
        setError("");
      } else if (e instanceof ApiError && (e.status === 404 || e.status === 405)) {
        setUnsupported(true);
        setError("Загрузка файлов на сервере пока не подключена. Укажите адрес ссылкой.");
      } else {
        setError(e instanceof Error ? e.message : "Не удалось загрузить файл.");
        setFailedFile(file);
      }
    } finally {
      setProgress(null);
      abort.current = null;
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const applyUrl = (raw: string) => {
    const ok = kind === "image" ? isValidPosterUrl(raw) : isValidVideoUrl(raw);
    if (!ok) {
      setUrlError(kind === "image" ? "Укажите адрес https://… или путь вида /posters/photo.jpg" : "Укажите https://-ссылку на файл .mp4 или .webm");
      return;
    }
    setUrlError("");
    onChange(raw.trim());
  };

  const preview = value.trim();
  return (
    <div className={styles.media} data-testid={testid}>
      <span className={styles.mediaLabel}>{label}</span>

      {preview ? (
        <div className={styles.mediaPreview}>
          {kind === "image" ? (
            <img src={resolvePosterUrl(preview)} alt="" loading="lazy" onError={(e) => ((e.currentTarget.style.visibility = "hidden"))} />
          ) : (
            <video src={preview} controls muted playsInline preload="metadata" />
          )}
        </div>
      ) : (
        <div className={styles.mediaEmpty}>{kind === "image" ? "Изображение не выбрано" : "Ролик не выбран"}</div>
      )}

      {uploading ? (
        <div className={styles.progressRow}>
          <div className={styles.progress} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((progress ?? 0) * 100)} data-testid="upload-progress">
            <div style={{ width: `${Math.round((progress ?? 0) * 100)}%` }} />
          </div>
          <span className={styles.progressText}>{Math.round((progress ?? 0) * 100)}%</span>
          <button type="button" className={styles.linkBtn} onClick={() => abort.current?.abort()}>
            Отмена
          </button>
        </div>
      ) : (
        <div className={styles.mediaActions}>
          <input
            ref={inputRef}
            type="file"
            hidden
            accept={types.join(",")}
            data-testid={`${testid}-file`}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void start(f);
            }}
          />
          <button type="button" className={styles.tool} onClick={() => inputRef.current?.click()} disabled={unsupported} data-testid={`${testid}-pick`}>
            <Icon name="plus" size={16} /> {preview ? "Заменить" : "Загрузить с устройства"}
          </button>
          {preview && (
            <button type="button" className={styles.tool} onClick={() => onChange("")} data-testid={`${testid}-remove`}>
              <Icon name="trash" size={16} /> Убрать
            </button>
          )}
        </div>
      )}

      {error && (
        <p className={styles.fieldError} role="alert" data-testid="upload-error">
          {error}{" "}
          {failedFile && (
            <button type="button" className={styles.linkBtn} onClick={() => void start(failedFile)} data-testid="upload-retry">
              Повторить
            </button>
          )}
        </p>
      )}
      {hint && <p className={styles.hint}>{hint}</p>}

      <details className={styles.urlAlt}>
        <summary>Указать адрес ссылкой</summary>
        <div className={styles.urlRow}>
          <input
            type="text"
            inputMode="url"
            autoCapitalize="none"
            spellCheck={false}
            value={urlText}
            placeholder={kind === "image" ? "https://… или /posters/photo.jpg" : "https://…/clip.mp4"}
            aria-label={`${label}: адрес`}
            aria-invalid={!!urlError}
            onChange={(e) => {
              setUrlText(e.target.value);
              setUrlError("");
            }}
            onBlur={() => urlText.trim() !== value.trim() && applyUrl(urlText)}
            data-testid={`${testid}-url`}
          />
        </div>
        {urlError && (
          <p className={styles.fieldError} role="alert">
            {urlError}
          </p>
        )}
      </details>
    </div>
  );
}
