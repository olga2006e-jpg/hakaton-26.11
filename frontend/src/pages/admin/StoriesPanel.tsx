import { useMemo, useRef, useState } from "react";
import { ApiError, api } from "../../api/client";
import { STORY_DEFAULT_MS, STORY_MAX_MS, STORY_MIN_MS, type ShowWithPerformances, type StoryAdmin, type StoryInput } from "../../api/types";
import StoryMedia from "../../components/StoryMedia/StoryMedia";
import Button from "../../components/ui/Button";
import Icon from "../../components/ui/Icon";
import { useAsync } from "../../hooks/useAsync";
import { confirmAction, haptic } from "../../telegram/webapp";
import { formatLongDateTime } from "../../utils/format";
import { resolvePosterUrl } from "../../utils/posters";
import { upcoming } from "../../utils/shows";
import styles from "./admin.module.css";

const TYPES = ["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm"];
const isVideo = (u: string) => /\.(mp4|webm)$/i.test(u);
const EMPTY: StoryInput = { title: "", description: "", media_url: "", duration_ms: STORY_DEFAULT_MS, show_id: null, performance_id: null, is_enabled: true };

interface Props {
  shows: ShowWithPerformances[];
  onMessage: (t: string, tone: "ok" | "error") => void;
}

/** «Истории» главного экрана: отдельный список, не зависящий от каталога спектаклей. */
export default function StoriesPanel({ shows, onMessage }: Props) {
  const list = useAsync(() => api.admin.stories.list(), []);
  const [editing, setEditing] = useState<{ id: number | null; data: StoryInput } | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const items = list.data ?? [];
  const showName = (id: number | null) => shows.find((s) => s.id === id)?.title;

  const fail = (e: unknown) => onMessage(e instanceof ApiError && (e.status === 404 || e.status === 405) ? "Истории на сервере пока не подключены." : (e as Error).message, "error");

  const move = async (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const ids = items.map((s) => s.id);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setBusyId(items[i].id);
    try {
      await api.admin.stories.reorder(ids);
      haptic.selection();
      await list.reload();
    } catch (e) {
      fail(e);
    } finally {
      setBusyId(null);
    }
  };
  const toggle = async (s: StoryAdmin) => {
    setBusyId(s.id);
    try {
      await api.admin.stories.update(s.id, { ...toInput(s), is_enabled: !s.is_enabled });
      onMessage(s.is_enabled ? "История скрыта с главного экрана" : "История снова на главном экране", "ok");
      await list.reload();
    } catch (e) {
      fail(e);
    } finally {
      setBusyId(null);
    }
  };
  const remove = async (s: StoryAdmin) => {
    if (!(await confirmAction(`Удалить историю «${s.title || "без названия"}»? Спектакль останется в каталоге.`))) return;
    setBusyId(s.id);
    try {
      await api.admin.stories.remove(s.id);
      onMessage("История удалена", "ok");
      await list.reload();
    } catch (e) {
      fail(e);
    } finally {
      setBusyId(null);
    }
  };
  const save = async (id: number | null, data: StoryInput) => {
    try {
      if (id) await api.admin.stories.update(id, data);
      else await api.admin.stories.create(data);
      onMessage(id ? "История сохранена" : "История добавлена на главный экран", "ok");
      setEditing(null);
      await list.reload();
    } catch (e) {
      fail(e);
    }
  };

  if (editing) return <StoryEditor key={editing.id ?? "new"} initial={editing.data} shows={shows} isNew={editing.id === null} onCancel={() => setEditing(null)} onSave={(d) => save(editing.id, d)} />;

  return (
    <div className={styles.storiesPanel} data-testid="stories-panel">
      <Button block onClick={() => setEditing({ id: null, data: EMPTY })} data-testid="new-story">
        <Icon name="plus" size={16} /> Новая история
      </Button>
      {list.loading && !list.data && <p className={styles.hint}>Загружаем…</p>}
      {list.error && <p className={styles.fieldError} role="alert">{list.error.message}</p>}
      {list.data && items.length === 0 && (
        <p className={styles.notice} role="note" data-testid="stories-empty">
          Пока вы не создали ни одной истории, на главном экране показываются афиши спектаклей. Как только появится первая история, на главном экране останутся только ваши истории.
        </p>
      )}
      <ul className={styles.showList} data-testid="stories-list">
        {items.map((s, i) => (
          <li key={s.id} className={`${styles.showItem} ${s.is_enabled ? "" : styles.hidden}`} data-testid="admin-story">
            <div className={styles.storyThumb}>
              {s.media_kind === "video" ? <video src={`${s.media_url}#t=0.1`} muted playsInline preload="metadata" /> : <img src={resolvePosterUrl(s.media_url)} alt="" loading="lazy" />}
            </div>
            <div className={styles.showInfo}>
              <strong>{s.title || "Без названия"}</strong>
              <span className={styles.sessionMeta}>
                {i + 1}-я · {s.media_kind === "video" ? "видео" : `фото, ${Math.round(s.duration_ms / 1000)} с`} · {s.is_enabled ? "на главном экране" : "скрыта"}
              </span>
              <span className={styles.sessionMeta}>{s.show_id ? `Ведёт: ${showName(s.show_id) ?? `спектакль № ${s.show_id}`}` : "Без ссылки на спектакль"}</span>
            </div>
            <div className={styles.showActions}>
              <button className={styles.iconBtn} disabled={i === 0 || busyId === s.id} onClick={() => move(i, -1)} aria-label={`Поднять выше: ${s.title}`} data-testid="story-up">
                <Icon name="chevronUp" size={18} />
              </button>
              <button className={styles.iconBtn} disabled={i === items.length - 1 || busyId === s.id} onClick={() => move(i, 1)} aria-label={`Опустить ниже: ${s.title}`} data-testid="story-down">
                <Icon name="chevronDown" size={18} />
              </button>
              <button className={styles.iconBtn} onClick={() => setEditing({ id: s.id, data: toInput(s) })} aria-label={`Изменить: ${s.title}`} data-testid="story-edit">
                <Icon name="edit" size={18} />
              </button>
              <button className={styles.iconBtn} disabled={busyId === s.id} onClick={() => toggle(s)} aria-label={s.is_enabled ? `Скрыть: ${s.title}` : `Показать: ${s.title}`} data-testid="story-toggle">
                <Icon name={s.is_enabled ? "eye" : "eyeOff"} size={18} />
              </button>
              <button className={styles.iconBtn} disabled={busyId === s.id} onClick={() => remove(s)} aria-label={`Удалить: ${s.title}`} data-testid="story-delete">
                <Icon name="trash" size={18} />
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

const toInput = (s: StoryAdmin): StoryInput => ({ title: s.title, description: s.description, media_url: s.media_url, duration_ms: s.duration_ms, show_id: s.show_id, performance_id: s.performance_id, is_enabled: s.is_enabled });

function StoryEditor({ initial, shows, isNew, onCancel, onSave }: { initial: StoryInput; shows: ShowWithPerformances[]; isNew: boolean; onCancel: () => void; onSave: (d: StoryInput) => Promise<void> }) {
  const [d, setD] = useState<StoryInput>(initial);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [replay, setReplay] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = <K extends keyof StoryInput>(k: K, v: StoryInput[K]) => setD((p) => ({ ...p, [k]: v }));
  const video = isVideo(d.media_url);
  const show = shows.find((s) => s.id === d.show_id);
  const sessions = useMemo(() => upcoming(show?.performances), [show]);

  const upload = async (f: File) => {
    setError("");
    if (!TYPES.includes(f.type)) return setError("Подойдут фото JPEG, PNG, WebP или видео MP4, WebM. Видео .mov с iPhone сначала переведите в MP4.");
    if (f.size > (f.type.startsWith("video") ? 60 : 10) * 1024 * 1024) return setError(f.type.startsWith("video") ? "Видео больше 60 МБ." : "Фото больше 10 МБ.");
    setProgress(0);
    try {
      const r = await api.admin.uploadMedia(f, setProgress);
      set("media_url", r.url);
      setReplay((n) => n + 1);
    } catch (e) {
      setError(e instanceof ApiError && (e.status === 404 || e.status === 405) ? "Загрузка файлов на сервере пока не подключена." : (e as Error).message);
    } finally {
      setProgress(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!d.media_url) return setError("Загрузите фото или видео.");
    setSaving(true);
    await onSave(d);
    setSaving(false);
  };

  return (
    <form className={styles.form} onSubmit={submit} data-testid="story-form">
      <h2 className={styles.formTitle}>{isNew ? "Новая история" : "Изменить историю"}</h2>

      <div className={styles.media}>
        <span className={styles.mediaLabel}>Фото или видео</span>
        <input ref={fileRef} type="file" hidden accept={TYPES.join(",")} data-testid="story-file" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
        {progress !== null ? (
          <div className={styles.progressRow}>
            <div className={styles.progress} role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${Math.round(progress * 100)}%` }} /></div>
            <span className={styles.progressText}>{Math.round(progress * 100)}%</span>
          </div>
        ) : (
          <div className={styles.mediaActions}>
            <button type="button" className={styles.tool} onClick={() => fileRef.current?.click()} data-testid="story-pick">
              <Icon name="plus" size={16} /> {d.media_url ? "Заменить" : "Загрузить с устройства"}
            </button>
          </div>
        )}
        <p className={styles.hint}>Лучше вертикальный кадр. Фото до 10 МБ, видео MP4 или WebM до 60 МБ.</p>
      </div>

      <label className={styles.field}>
        <span>Заголовок</span>
        <input value={d.title} maxLength={120} onChange={(e) => set("title", e.target.value)} placeholder="Например, «Премьера в декабре»" data-testid="story-title" />
      </label>
      <label className={styles.field}>
        <span>Описание</span>
        <textarea value={d.description} maxLength={300} rows={3} onChange={(e) => set("description", e.target.value)} data-testid="story-desc" />
        <small className={styles.hint}>{d.description.length} из 300</small>
      </label>

      <label className={styles.field}>
        <span>Спектакль</span>
        <select value={d.show_id ?? ""} onChange={(e) => setD((p) => ({ ...p, show_id: e.target.value ? Number(e.target.value) : null, performance_id: null }))} data-testid="story-show">
          <option value="">Без ссылки на спектакль</option>
          {shows.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
        </select>
        <small className={styles.hint}>Если выбрать спектакль, под историей появится кнопка покупки.</small>
      </label>
      {show && (
        <label className={styles.field}>
          <span>Сеанс</span>
          <select value={d.performance_id ?? ""} onChange={(e) => set("performance_id", e.target.value ? Number(e.target.value) : null)} data-testid="story-perf">
            <option value="">Любой — зритель выберет сам</option>
            {sessions.map((p) => <option key={p.id} value={p.id}>{formatLongDateTime(p.starts_at)}</option>)}
          </select>
        </label>
      )}

      {video ? (
        <p className={styles.hint} data-testid="story-duration-video">Видео показывается до конца: длительность берётся из самого ролика.</p>
      ) : (
        <label className={styles.field}>
          <span>Сколько секунд показывать фото: {Math.round(d.duration_ms / 1000)}</span>
          <input type="range" min={STORY_MIN_MS / 1000} max={STORY_MAX_MS / 1000} step={1} value={Math.round(d.duration_ms / 1000)} onChange={(e) => set("duration_ms", Number(e.target.value) * 1000)} data-testid="story-duration" />
        </label>
      )}

      <label className={styles.checkRow}>
        <input type="checkbox" checked={d.is_enabled} onChange={(e) => set("is_enabled", e.target.checked)} data-testid="story-enabled" />
        <span>Показывать на главном экране</span>
      </label>

      <div className={styles.field}>
        <span>Предпросмотр</span>
        <div className={styles.storyPreview} data-testid="story-preview">
          {d.media_url ? (
            <>
              <StoryMedia key={`${d.media_url}-${replay}`} media={video ? { kind: "video", src: d.media_url, poster: show?.poster_url } : { kind: "image", src: d.media_url }} title={d.title} active paused={false} durationMs={d.duration_ms} onProgress={() => {}} onEnded={() => {}} />
              <div className={styles.storyPreviewShade} />
              <div className={styles.storyPreviewText}>
                {d.title && <strong>{d.title}</strong>}
                {d.description && <span>{d.description}</span>}
                {show && <em>Выбрать места</em>}
              </div>
            </>
          ) : (
            <div className={styles.mediaEmpty}>Загрузите фото или видео</div>
          )}
        </div>
        {d.media_url && <button type="button" className={styles.linkBtn} onClick={() => setReplay((n) => n + 1)}>Показать заново</button>}
      </div>

      {error && <p className={styles.fieldError} role="alert" data-testid="story-error">{error}</p>}
      <div className={styles.formActions}>
        <Button type="submit" loading={saving} disabled={progress !== null} data-testid="story-save">Сохранить</Button>
        <Button type="button" variant="secondary" onClick={onCancel}>Отмена</Button>
      </div>
    </form>
  );
}
