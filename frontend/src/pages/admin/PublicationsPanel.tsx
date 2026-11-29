import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api } from "../../api/client";
import type { PublicationConfig, PublicationDraft, ShowWithPerformances } from "../../api/types";
import Button from "../../components/ui/Button";
import Icon from "../../components/ui/Icon";
import { useAsync } from "../../hooks/useAsync";
import { confirmAction, haptic } from "../../telegram/webapp";
import { formatLongDateTime } from "../../utils/format";
import { copyText } from "../../utils/links";
import { resolvePosterUrl } from "../../utils/posters";
import { upcoming } from "../../utils/shows";
import styles from "./admin.module.css";

const TYPES = ["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm"];
const isVideo = (u: string) => /\.(mp4|webm)$/i.test(u);
const COMPACT_KEY = "admin.pub.compact";
const readCompact = () => {
  try {
    return sessionStorage.getItem(COMPACT_KEY) !== "0"; // по умолчанию включён
  } catch {
    return true;
  }
};
const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`);

/** Публикация в канал для сотрудника без технических навыков: 6 шагов, без ссылок и токенов вручную. */
export default function PublicationsPanel({ shows, onMessage }: { shows: ShowWithPerformances[]; onMessage: (t: string, tone: "ok" | "error") => void }) {
  const cfg = useAsync<PublicationConfig | null>(() => api.admin.publications.config().catch(() => null), []);
  const [showId, setShowId] = useState<number | null>(shows[0]?.id ?? null);
  const [perfId, setPerfId] = useState<number | null>(null);
  const [draft, setDraft] = useState<PublicationDraft | null>(null);
  const [compact, setCompactState] = useState(readCompact);
  const [text, setText] = useState("");
  const [media, setMedia] = useState("");
  const [busy, setBusy] = useState<"draft" | "publish" | "test" | "upload" | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [done, setDone] = useState<string>("");
  const key = useRef(newKey());
  const fileRef = useRef<HTMLInputElement>(null);

  // Список спектаклей мог прийти уже после первого показа панели (вкладка восстановлена после перезагрузки): выбираем первый
  useEffect(() => {
    if (showId === null && shows.length) setShowId(shows[0].id);
  }, [shows, showId]);
  const show = shows.find((s) => s.id === showId);
  const sessions = useMemo(() => upcoming(show?.performances), [show]);

  // Любое изменение выбора/текста/медиа — это уже другая публикация: новый ключ, прежний результат сбрасывается
  useEffect(() => {
    key.current = newKey();
    setDone("");
  }, [showId, perfId, text, media, compact]);
  useEffect(() => {
    setPerfId(null);
    setDraft(null);
    setText("");
    setMedia("");
    setError("");
  }, [showId]);

  // Ссылка на сеанс собирается сервером; при смене режима обновляем предпросмотр сразу, текст поста не трогаем
  const setCompact = (v: boolean) => {
    setCompactState(v);
    try {
      sessionStorage.setItem(COMPACT_KEY, v ? "1" : "0");
    } catch {
      /* не критично */
    }
    if (draft && showId && perfId) {
      api.admin.publications.draft(showId, perfId, v).then((d) => setDraft((cur) => (cur ? { ...cur, link: d.link, compact: d.compact } : cur))).catch((e) => setError((e as Error).message));
    }
  };

  const makeDraft = async () => {
    if (!showId) return;
    setBusy("draft");
    setError("");
    try {
      const d = await api.admin.publications.draft(showId, perfId, compact);
      setDraft(d);
      setText(d.text);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const upload = async (f: File) => {
    setError("");
    if (!TYPES.includes(f.type)) return setError("Подойдут фото JPEG, PNG, WebP или видео MP4, WebM.");
    if (f.size > (f.type.startsWith("video") ? 60 : 10) * 1024 * 1024) return setError(f.type.startsWith("video") ? "Видео больше 60 МБ." : "Фото больше 10 МБ.");
    setBusy("upload");
    setProgress(0);
    try {
      const r = await api.admin.uploadMedia(f, setProgress);
      setMedia(r.url);
    } catch (e) {
      setError(e instanceof ApiError && (e.status === 404 || e.status === 405) ? "Загрузка файлов на сервере пока не подключена." : (e as Error).message);
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const sendTest = async () => {
    if (!showId || !text.trim() || busy) return;
    setBusy("test");
    setError("");
    try {
      await api.admin.publications.publish({ show_id: showId, performance_id: perfId, text, media_url: media || null, idempotency_key: newKey(), target: "me", compact });
      haptic.notify("success");
      onMessage("Пробный пост отправлен вам в личные сообщения от бота. В канале ничего не появилось.", "ok");
    } catch (e) {
      haptic.notify("error");
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const publish = async () => {
    if (!showId || !text.trim() || busy) return;
    if (!(await confirmAction("Опубликовать пост в канале? Он сразу станет виден подписчикам, отменить отправку нельзя."))) return;
    setBusy("publish");
    setError("");
    try {
      const r = await api.admin.publications.publish({ show_id: showId, performance_id: perfId, text, media_url: media || null, idempotency_key: key.current, compact });
      haptic.notify("success");
      setDone(r.status === "dry_run" ? "Тестовый режим: в канал ничего не отправлено." : r.already ? "Эта публикация уже была отправлена." : "Опубликовано в канале.");
      onMessage(r.status === "dry_run" ? "Проверка прошла, в канал ничего не отправлено (тестовый режим)" : "Пост опубликован в канале", "ok");
    } catch (e) {
      haptic.notify("error");
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const copyPostText = async () => {
    const ok = await copyText(text);
    onMessage(ok ? "Текст скопирован. Кнопки «Купить билет» в нём нет — её добавляет только публикация из кабинета." : "Не удалось скопировать — выделите текст вручную", ok ? "ok" : "error");
  };
  const copyButtonLink = async () => {
    const ok = draft?.link ? await copyText(draft.link) : false; // ровно та ссылка, что в кнопке
    onMessage(ok ? "Ссылка скопирована" : "Не удалось скопировать ссылку", ok ? "ok" : "error");
  };

  if (shows.length === 0) return <p className={styles.hint}>Сначала создайте спектакль.</p>;
  const c = cfg.data;
  const canPublish = !!c && (c.dry_run || (c.channel_configured && c.bot_configured && c.link_configured));

  return (
    <ol className={styles.steps} data-testid="publications-panel">
      <li className={styles.step}>
        <h2 className={styles.stepTitle}>Спектакль</h2>
        <label className={styles.field}>
          <select value={showId ?? ""} onChange={(e) => setShowId(Number(e.target.value))} aria-label="Спектакль" data-testid="pub-show">
            {shows.map((s) => (
              <option key={s.id} value={s.id}>{s.title}</option>
            ))}
          </select>
        </label>
      </li>

      <li className={styles.step}>
        <h2 className={styles.stepTitle}>Сеанс</h2>
        <label className={styles.field}>
          <select value={perfId ?? ""} onChange={(e) => setPerfId(e.target.value ? Number(e.target.value) : null)} aria-label="Сеанс" data-testid="pub-perf">
            <option value="">Без конкретного сеанса</option>
            {sessions.map((p) => (
              <option key={p.id} value={p.id}>{formatLongDateTime(p.starts_at)}</option>
            ))}
          </select>
        </label>
        <p className={styles.hint}>Необязательно. Если выбрать сеанс, кнопка «Купить билет» откроет именно его.</p>
        {perfId && (
          <label className={styles.checkRow}>
            <input type="checkbox" checked={compact} onChange={(e) => setCompact(e.target.checked)} data-testid="pub-compact" /> Компактный режим
          </label>
        )}
      </li>

      <li className={styles.step}>
        <h2 className={styles.stepTitle}>Текст поста</h2>
        <Button variant="secondary" onClick={makeDraft} loading={busy === "draft"} data-testid="pub-draft">
          {draft ? "Составить заново" : "Составить текст"}
        </Button>
        {draft && (
          <label className={styles.field}>
            <span>Можно править</span>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={9} maxLength={4000} data-testid="pub-text" />
            <small className={styles.hint}>{text.length} знаков{media ? " (при фото или видео — не больше 1024)" : ""}</small>
          </label>
        )}
      </li>

      <li className={styles.step}>
        <h2 className={styles.stepTitle}>Фото или видео</h2>
        <p className={styles.hint}>Необязательно. Фото до 10 МБ, видео MP4 или WebM до 60 МБ.</p>
        <input ref={fileRef} type="file" hidden accept={TYPES.join(",")} data-testid="pub-file" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
        {busy === "upload" ? (
          <div className={styles.progressRow}>
            <div className={styles.progress} role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${Math.round(progress * 100)}%` }} /></div>
            <span className={styles.progressText}>{Math.round(progress * 100)}%</span>
          </div>
        ) : (
          <div className={styles.mediaActions}>
            <button type="button" className={styles.tool} onClick={() => fileRef.current?.click()} data-testid="pub-pick">
              <Icon name="plus" size={16} /> {media ? "Заменить" : "Загрузить с устройства"}
            </button>
            {media && (
              <button type="button" className={styles.tool} onClick={() => setMedia("")}>
                <Icon name="trash" size={16} /> Убрать
              </button>
            )}
          </div>
        )}
      </li>

      <li className={styles.step}>
        <h2 className={styles.stepTitle}>Так пост увидят в канале</h2>
        {draft ? (
          <>
            <div className={styles.tgPost} data-testid="pub-preview">
              <div className={styles.tgBubble}>
                {media && (isVideo(media) ? <video src={media} controls muted playsInline preload="metadata" /> : <img src={resolvePosterUrl(media)} alt="" />)}
                <div className={styles.postText} data-testid="pub-preview-text">{text}</div>
              </div>
              <div className={styles.tgButton} data-testid="pub-button" role="presentation">{draft.button_text}</div>
            </div>
            <p className={styles.hint} data-testid="pub-link-url" style={{ wordBreak: "break-all" }}>{draft.link}</p>
            <p className={styles.hint} data-testid="pub-link">
              Кнопка откроет: {draft.link ? (perfId ? `выбранный сеанс (${compact ? "компактное окно" : "обычное окно"})` : "страницу спектакля") : "ссылка появится, когда на сервере указано имя бота"}. Ссылку в текст вставлять не нужно — она уже в кнопке.
            </p>
          </>
        ) : (
          <p className={styles.hint}>Сначала составьте текст.</p>
        )}
      </li>

      <li className={styles.step}>
        <h2 className={styles.stepTitle}>Отправка</h2>
        {c && !canPublish && (
          <p className={styles.notice} role="note" data-testid="pub-config-note">
            Публикация в канал пока не настроена на сервере{!c.channel_configured ? " (не указан канал)" : !c.link_configured ? " (не указано имя бота)" : ""}.
          </p>
        )}
        {c?.dry_run && <p className={styles.notice} role="note">Тестовый режим: пост проверяется, но в канал не отправляется.</p>}

        <div className={styles.sendBlock}>
          <h3>1. Проверьте на себе</h3>
          <p className={styles.hint}>Бот пришлёт этот пост только вам в личные сообщения — ровно в таком виде, как увидят подписчики. В канал ничего не уходит.</p>
          <Button variant="secondary" onClick={sendTest} loading={busy === "test"} disabled={!draft || !text.trim() || !c?.bot_configured || busy === "upload" || busy === "publish"} data-testid="pub-test">
            Отправить пробный пост мне
          </Button>
        </div>

        <div className={styles.sendBlock}>
          <h3>2. Опубликуйте в канале</h3>
          <p className={styles.hint}>Пост сразу появится в канале с кнопкой «Купить билет». Отменить отправку нельзя.</p>
          <Button onClick={publish} loading={busy === "publish"} disabled={!draft || !text.trim() || !canPublish || !!done || busy === "upload" || busy === "test"} data-testid="pub-publish">
            Опубликовать в канале
          </Button>
        </div>

        <details className={styles.urlAlt}>
          <summary>Опубликовать вручную (без кнопки)</summary>
          <p className={styles.hint}>Если вставить скопированный текст в канал самостоятельно, он выйдет простым сообщением. Кнопку «Купить билет» добавляет только публикация из кабинета.</p>
          <div className={styles.formActions}>
            <Button variant="secondary" onClick={copyPostText} disabled={!draft || !text.trim()} data-testid="pub-copy">Скопировать текст</Button>
            <Button variant="secondary" onClick={copyButtonLink} disabled={!draft?.link} data-testid="pub-copy-link">Скопировать ссылку</Button>
          </div>
        </details>
        {done && <p className={`${styles.banner} ${styles.ok}`} role="status" data-testid="pub-done">{done}</p>}
        {error && <p className={styles.fieldError} role="alert" data-testid="pub-error">{error}</p>}
      </li>
    </ol>
  );
}
