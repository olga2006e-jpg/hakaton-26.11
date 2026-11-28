import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api } from "../../api/client";
import { STORY_DEFAULT_MS, STORY_MAX_MS, STORY_MIN_MS, type ShowWithPerformances, type StoryAdmin, type StoryInput } from "../../api/types";
import { useBackOverride } from "../../components/Layout/BackContext";
import StoryMedia from "../../components/StoryMedia/StoryMedia";
import StoryPlayer from "../../components/StoryPlayer/StoryPlayer";
import Button from "../../components/ui/Button";
import Icon from "../../components/ui/Icon";
import { useAsync } from "../../hooks/useAsync";
import { confirmLeave, useUnsavedGuard } from "../../hooks/useUnsavedGuard";
import { confirmAction, haptic } from "../../telegram/webapp";
import { formatLongDateTime } from "../../utils/format";
import { resolvePosterUrl } from "../../utils/posters";
import { upcoming } from "../../utils/shows";
import { loadStoryItems } from "../../utils/stories";
import SaveStatus, { type SaveState } from "./SaveStatus";
import styles from "./admin.module.css";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const VIDEO_TYPES = ["video/mp4", "video/webm"];
const isVideoUrl = (u: string) => /\.(mp4|webm)$/i.test(u);
type Kind = "poster" | "photo" | "video";
const KIND_LABEL: Record<Kind, string> = { poster: "Афиша", photo: "Фото", video: "Видео" };
const kindOf = (s: Pick<StoryAdmin, "media_kind">): Kind => (s.media_kind === "poster" ? "poster" : s.media_kind === "video" ? "video" : "photo");
const EMPTY: StoryInput = { kind: "media", title: "", description: "", media_url: "", duration_ms: STORY_DEFAULT_MS, show_id: null, performance_id: null, is_enabled: true };
const toInput = (s: StoryAdmin): StoryInput => ({ kind: s.media_kind === "poster" ? "poster" : "media", title: s.title, description: s.description, media_url: s.media_url, duration_ms: s.duration_ms, show_id: s.show_id, performance_id: s.performance_id, is_enabled: s.is_enabled });
const same = (a: StoryInput, b: StoryInput) => JSON.stringify(a) === JSON.stringify(b);

interface Props {
  shows: ShowWithPerformances[];
  onMessage: (t: string, tone: "ok" | "error") => void;
  /** Родитель знает, есть ли несохранённые изменения (предупреждение при смене раздела) */
  onDirtyChange?: (dirty: boolean) => void;
}

/** «Истории»: ОДНА последовательность главного экрана — афиши спектаклей, свои фото и свои видео вперемешку, в одном порядке. */
export default function StoriesPanel({ shows, onMessage, onDirtyChange }: Props) {
  const list = useAsync(() => api.admin.stories.list(), []);
  const [editing, setEditing] = useState<{ id: number | null; kind: Kind; data: StoryInput } | null>(null);
  const [picking, setPicking] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [previewing, setPreviewing] = useState<Awaited<ReturnType<typeof loadStoryItems>> | null>(null);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const items = list.data ?? [];
  const show = (id: number | null) => shows.find((s) => s.id === id);

  const fail = (e: unknown) => onMessage(e instanceof ApiError && (e.status === 404 || e.status === 405) ? "Истории на сервере пока не подключены." : (e as Error).message, "error");
  const run = async (id: number | null, f: () => Promise<void>) => {
    setBusyId(id);
    try {
      await f();
      await list.reload();
    } catch (e) {
      fail(e);
    } finally {
      setBusyId(null);
    }
  };

  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const ids = items.map((s) => s.id);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    haptic.selection();
    void run(items[i].id, () => api.admin.stories.reorder(ids));
  };
  const toggle = (s: StoryAdmin) =>
    run(s.id, async () => {
      await api.admin.stories.update(s.id, { ...toInput(s), is_enabled: !s.is_enabled });
      onMessage(s.is_enabled ? "Скрыто с главного экрана" : "Снова на главном экране", "ok");
    });
  const remove = async (s: StoryAdmin) => {
    if (!(await confirmAction(`Удалить «${s.title || show(s.show_id)?.title || "без названия"}» из последовательности? Спектакль останется в каталоге.`))) return;
    await run(s.id, async () => {
      await api.admin.stories.remove(s.id);
      onMessage("Удалено из последовательности", "ok");
    });
  };
  const addPosters = async () => {
    const ids = [...checked];
    if (!ids.length) return;
    setBusyId(-1);
    try {
      for (const id of ids) await api.admin.stories.create({ ...EMPTY, kind: "poster", show_id: id });
      onMessage(ids.length === 1 ? "Афиша добавлена в конец последовательности" : `Афиш добавлено: ${ids.length}. Они в конце последовательности.`, "ok");
      setChecked(new Set());
      setPicking(false);
      await list.reload();
    } catch (e) {
      fail(e);
      await list.reload();
    } finally {
      setBusyId(null);
    }
  };
  const openPreview = async () => {
    try {
      setPreviewing(await loadStoryItems());
    } catch (e) {
      fail(e);
    }
  };
  const save = async (id: number | null, data: StoryInput) => {
    if (id) await api.admin.stories.update(id, data);
    else await api.admin.stories.create(data);
    await list.reload();
  };

  if (editing)
    return (
      <StoryEditor
        key={editing.id ?? `new-${editing.kind}`}
        kind={editing.kind}
        initial={editing.data}
        shows={shows}
        isNew={editing.id === null}
        onDirtyChange={onDirtyChange}
        onClose={() => setEditing(null)}
        onSave={(d) => save(editing.id, d)}
      />
    );

  const inSequence = new Set(items.filter((s) => s.media_kind === "poster").map((s) => s.show_id));
  const available = shows.filter((s) => s.is_active && !inSequence.has(s.id));
  const enabled = items.filter((s) => s.is_enabled).length;

  return (
    <div className={styles.storiesPanel} data-testid="stories-panel">
      <p className={styles.hint}>Это вся последовательность главного экрана: афиши спектаклей, ваши фото и видео — в одном порядке. После последней истории показ начинается с первой.</p>
      <div className={styles.kindPick} data-testid="new-menu">
        <Button block onClick={() => setEditing({ id: null, kind: "photo", data: EMPTY })} data-testid="new-photo"><Icon name="plus" size={16} /> Фото</Button>
        <Button block variant="secondary" onClick={() => setEditing({ id: null, kind: "video", data: EMPTY })} data-testid="new-video"><Icon name="plus" size={16} /> Видео</Button>
        <Button block variant="secondary" onClick={() => setPicking((v) => !v)} data-testid="new-poster"><Icon name="plus" size={16} /> Афиши спектаклей</Button>
      </div>

      {picking && (
        <div className={styles.mediaState} data-testid="poster-picker">
          {available.length === 0 ? (
            <p>Все афиши уже в последовательности.</p>
          ) : (
            <>
              <p><b>Какие афиши показывать?</b></p>
              {available.map((s) => (
                <label key={s.id} className={styles.checkRow}>
                  <input type="checkbox" checked={checked.has(s.id)} onChange={(e) => setChecked((p) => { const n = new Set(p); if (e.target.checked) n.add(s.id); else n.delete(s.id); return n; })} data-testid={`pick-poster-${s.id}`} />
                  <span>{s.title}</span>
                </label>
              ))}
              <Button onClick={addPosters} loading={busyId === -1} disabled={checked.size === 0} data-testid="add-posters">Добавить выбранные ({checked.size})</Button>
            </>
          )}
        </div>
      )}

      {list.loading && !list.data && <p className={styles.hint}>Загружаем…</p>}
      {list.error && <p className={styles.fieldError} role="alert">{list.error.message}</p>}
      {list.data && items.length === 0 && (
        <p className={styles.notice} role="note" data-testid="stories-empty">
          Последовательность ещё не настроена, поэтому на главном экране показываются афиши всех спектаклей. Как только вы добавите первый элемент, останется только то, что вы выбрали. Если скрыть всё, приложение откроет каталог.
        </p>
      )}
      {items.length > 0 && enabled === 0 && <p className={styles.notice} role="note" data-testid="stories-all-off">Всё скрыто: при открытии приложения зрители увидят каталог.</p>}

      <ul className={styles.showList} data-testid="stories-list">
        {items.map((s, i) => {
          const k = kindOf(s);
          const sh = show(s.show_id);
          const thumb = k === "poster" ? sh?.poster_url || sh?.gallery?.[0] || "" : s.media_url;
          return (
            <li key={s.id} className={`${styles.showItem} ${s.is_enabled ? "" : styles.hidden}`} data-testid="admin-story" data-kind={k}>
              <div className={styles.storyThumb}>
                {k === "video" ? <video src={`${s.media_url}#t=0.1`} muted playsInline preload="metadata" /> : thumb ? <img src={resolvePosterUrl(thumb)} alt="" loading="lazy" /> : null}
              </div>
              <div className={styles.showInfo}>
                <strong>{s.title || sh?.title || "Без названия"}</strong>
                <span className={styles.sessionMeta}>
                  <span className={styles.kindBadge}>{KIND_LABEL[k]}</span>
                  {i + 1}-я · {k === "video" ? "до конца ролика" : `${Math.round(s.duration_ms / 1000)} с`} · {s.is_enabled ? "показывается" : "скрыта"}
                </span>
                <span className={styles.sessionMeta}>{s.show_id ? `Спектакль: ${sh?.title ?? `№ ${s.show_id}`}` : "Без ссылки на спектакль"}</span>
              </div>
              <div className={styles.showActions}>
                <button className={styles.iconBtn} disabled={i === 0 || busyId === s.id} onClick={() => move(i, -1)} aria-label={`Поднять выше: ${s.title || sh?.title}`} data-testid="story-up"><Icon name="chevronUp" size={18} /></button>
                <button className={styles.iconBtn} disabled={i === items.length - 1 || busyId === s.id} onClick={() => move(i, 1)} aria-label={`Опустить ниже: ${s.title || sh?.title}`} data-testid="story-down"><Icon name="chevronDown" size={18} /></button>
                <button className={styles.iconBtn} onClick={() => setEditing({ id: s.id, kind: k, data: toInput(s) })} aria-label={`Изменить: ${s.title || sh?.title}`} data-testid="story-edit"><Icon name="edit" size={18} /></button>
                <button className={styles.iconBtn} disabled={busyId === s.id} onClick={() => toggle(s)} aria-label={s.is_enabled ? `Скрыть: ${s.title || sh?.title}` : `Показать: ${s.title || sh?.title}`} data-testid="story-toggle"><Icon name={s.is_enabled ? "eye" : "eyeOff"} size={18} /></button>
                <button className={styles.iconBtn} disabled={busyId === s.id} onClick={() => remove(s)} aria-label={`Удалить: ${s.title || sh?.title}`} data-testid="story-delete"><Icon name="trash" size={18} /></button>
              </div>
            </li>
          );
        })}
      </ul>

      <Button variant="secondary" block onClick={openPreview} data-testid="preview-sequence"><Icon name="eye" size={16} /> Предпросмотр последовательности</Button>
      {previewing && (
        <div className={styles.previewOverlay} data-testid="sequence-preview">
          <div>
            {previewing.items.length === 0 ? (
              <p className={styles.notice}>Пока нечего показывать: приложение откроет каталог. <button className={styles.linkBtn} onClick={() => setPreviewing(null)}>Закрыть</button></p>
            ) : (
              <StoryPlayer items={previewing.items} preview onClose={() => setPreviewing(null)} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

type MediaPhase = { s: "idle" } | { s: "uploading"; p: number } | { s: "processing" } | { s: "ready"; note?: string; warn?: boolean } | { s: "error"; msg: string; file?: File };

function StoryEditor({ kind, initial, shows, isNew, onClose, onSave, onDirtyChange }: { kind: Kind; initial: StoryInput; shows: ShowWithPerformances[]; isNew: boolean; onClose: () => void; onSave: (d: StoryInput) => Promise<void>; onDirtyChange?: (d: boolean) => void }) {
  const [d, setD] = useState<StoryInput>(kind === "poster" ? { ...initial, kind: "poster" } : initial);
  const baseline = useRef<StoryInput>(d);
  const [phase, setPhase] = useState<MediaPhase>({ s: "idle" });
  const [state, setState] = useState<SaveState>("clean");
  const [err, setErr] = useState("");
  const [replay, setReplay] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const busyMedia = phase.s === "uploading" || phase.s === "processing";
  const dirty = !same(d, baseline.current);
  const isVideo = isVideoUrl(d.media_url);
  const poster = d.kind === "poster";
  const sh = shows.find((s) => s.id === d.show_id);
  const sessions = useMemo(() => upcoming(sh?.performances), [sh]);
  const set = <K extends keyof StoryInput>(k: K, v: StoryInput[K]) => {
    setD((p) => ({ ...p, [k]: v }));
    setState((s) => (s === "saving" ? s : "dirty"));
  };
  useUnsavedGuard(dirty || busyMedia);
  const report = (v: boolean) => onDirtyChange?.(v);
  useEffect(() => {
    onDirtyChange?.(dirty || busyMedia);
    return () => onDirtyChange?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty, busyMedia]);
  const tryClose = async () => {
    if (await confirmLeave(dirty || busyMedia)) {
      report(false);
      onClose();
    }
  };
  useBackOverride(() => void tryClose());

  const accept = kind === "video" ? VIDEO_TYPES : IMAGE_TYPES;

  const upload = async (f: File) => {
    setErr("");
    if (!accept.includes(f.type)) {
      setPhase({ s: "error", msg: kind === "video" ? "Для видео подойдут MP4 и WebM. Ролики .mov с iPhone сначала переведите в MP4." : "Для фото подойдут JPEG, PNG и WebP. HEIC сначала сохраните как JPEG.", file: undefined });
      return;
    }
    const max = f.type.startsWith("video") ? 60 : 10;
    if (f.size > max * 1024 * 1024) {
      setPhase({ s: "error", msg: `Файл больше ${max} МБ. Сожмите его и загрузите снова.` });
      return;
    }
    setPhase({ s: "uploading", p: 0 });
    try {
      const r = await api.admin.uploadMedia(f, (p) => setPhase({ s: "uploading", p }));
      let url = r.url;
      let note: string | undefined;
      let warn = false;
      if (r.kind === "video") {
        setPhase({ s: "processing" });
        try {
          const o = await api.admin.optimizeVideo(r.url);
          url = o.url;
          if (!o.optimized) {
            warn = true;
            note = o.reason === "ffmpeg_unavailable" ? "Сервер не умеет готовить видео для телефона: оно сохранено как есть и на iPhone может не заиграть." : "Не удалось подготовить видео для телефона: оно сохранено как есть.";
          }
        } catch {
          warn = true;
          note = "Видео загружено, но подготовить его для телефона не удалось.";
        }
      }
      setD((p) => ({ ...p, media_url: url }));
      setState("dirty");
      setReplay((n) => n + 1);
      setPhase({ s: "ready", note, warn });
    } catch (e) {
      setPhase({ s: "error", msg: e instanceof ApiError && (e.status === 404 || e.status === 405) ? "Загрузка файлов на сервере пока не подключена." : (e as Error).message, file: f });
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state === "saving" || busyMedia) return; // защита от двойной отправки
    if (poster ? !d.show_id : !d.media_url) {
      setErr(poster ? "Выберите спектакль." : kind === "video" ? "Загрузите видео." : "Загрузите фото.");
      setState("error");
      return;
    }
    setErr("");
    setState("saving");
    try {
      await onSave(d);
      baseline.current = d;
      setState("saved");
      report(false);
      haptic.notify("success");
      window.setTimeout(onClose, 1100); // кратко показываем «Изменения сохранены» у кнопки и возвращаемся к списку
    } catch (e2) {
      setErr((e2 as Error).message);
      setState("error");
      haptic.notify("error");
    }
  };

  const noun = kind === "video" ? "Видео" : "Фото";
  const mediaMsg = (() => {
    switch (phase.s) {
      case "uploading": return `${noun === "Видео" ? "Видео загружается" : "Фото загружается"}… ${Math.round(phase.p * 100)}%`;
      case "processing": return "Видео обрабатывается… Это может занять до минуты, не закрывайте страницу.";
      case "ready": return `${noun === "Видео" ? "Видео загружено" : "Фото загружено"}. История ещё не сохранена — нажмите «Сохранить» внизу.${phase.note ? " " + phase.note : ""}`;
      case "error": return phase.msg;
      default: return "";
    }
  })();

  return (
    <form className={styles.form} onSubmit={submit} data-testid="story-form" data-kind={d.kind}>
      <h2 className={styles.formTitle}>{isNew ? (poster ? "Новая афиша" : kind === "video" ? "Новое видео" : "Новое фото") : "Изменить"}</h2>

      {!poster && (
        <div className={styles.media}>
          <span className={styles.mediaLabel}>{noun}</span>
          <input ref={fileRef} type="file" hidden accept={accept.join(",")} data-testid="story-file" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
          <div className={styles.mediaActions}>
            <button type="button" className={styles.tool} disabled={busyMedia} onClick={() => fileRef.current?.click()} data-testid="story-pick">
              <Icon name="plus" size={16} /> {d.media_url ? "Заменить" : "Загрузить с устройства"}
            </button>
          </div>
          {phase.s === "uploading" && (
            <div className={styles.progressRow}>
              <div className={styles.progress} role="progressbar" aria-valuenow={Math.round(phase.p * 100)} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${Math.round(phase.p * 100)}%` }} /></div>
            </div>
          )}
          {mediaMsg && (
            <p className={`${styles.mediaState} ${phase.s === "ready" && !phase.warn ? styles.ok : phase.s === "error" || (phase.s === "ready" && phase.warn) ? styles.warn : ""}`} role={phase.s === "error" ? "alert" : "status"} data-testid="media-status" data-phase={phase.s}>
              {mediaMsg}{" "}
              {phase.s === "error" && phase.file && <button type="button" className={styles.linkBtn} onClick={() => void upload(phase.file!)} data-testid="upload-retry">Повторить</button>}
            </p>
          )}
          <p className={styles.hint}>{kind === "video" ? "Лучше вертикальное видео до 60 МБ (MP4 или WebM). Сервер подготовит его для телефона." : "Лучше вертикальный кадр до 10 МБ."}</p>
        </div>
      )}

      {poster && (
        <label className={styles.field}>
          <span>Спектакль</span>
          <select value={d.show_id ?? ""} onChange={(e) => setD((p) => ({ ...p, show_id: e.target.value ? Number(e.target.value) : null, performance_id: null }))} data-testid="story-show">
            <option value="">Выберите спектакль</option>
            {shows.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
          <small className={styles.hint}>Картинка берётся из афиши спектакля, её не нужно загружать.</small>
        </label>
      )}

      <label className={styles.field}>
        <span>Заголовок{poster ? " (необязательно)" : ""}</span>
        <input value={d.title} maxLength={120} onChange={(e) => set("title", e.target.value)} placeholder={poster ? sh?.title ?? "По умолчанию — название спектакля" : "Например, «Премьера в декабре»"} data-testid="story-title" />
      </label>
      <label className={styles.field}>
        <span>Описание</span>
        <textarea value={d.description} maxLength={300} rows={3} onChange={(e) => set("description", e.target.value)} data-testid="story-desc" />
        <small className={styles.hint}>{d.description.length} из 300</small>
      </label>

      {!poster && (
        <label className={styles.field}>
          <span>Спектакль (необязательно)</span>
          <select value={d.show_id ?? ""} onChange={(e) => setD((p) => ({ ...p, show_id: e.target.value ? Number(e.target.value) : null, performance_id: null }))} data-testid="story-show">
            <option value="">Без ссылки на спектакль</option>
            {shows.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
          <small className={styles.hint}>Если выбрать спектакль, под историей появится кнопка покупки.</small>
        </label>
      )}
      {sh && (
        <label className={styles.field}>
          <span>Сеанс</span>
          <select value={d.performance_id ?? ""} onChange={(e) => set("performance_id", e.target.value ? Number(e.target.value) : null)} data-testid="story-perf">
            <option value="">Любой — зритель выберет сам</option>
            {sessions.map((p) => <option key={p.id} value={p.id}>{formatLongDateTime(p.starts_at)}</option>)}
          </select>
        </label>
      )}

      {kind === "video" || isVideo ? (
        <p className={styles.hint} data-testid="story-duration-video">Видео показывается до конца: длительность берётся из самого ролика.</p>
      ) : (
        <label className={styles.field}>
          <span>Сколько секунд показывать: {Math.round(d.duration_ms / 1000)}</span>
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
          {(poster ? sh?.poster_url || sh?.gallery?.[0] : d.media_url) ? (
            <>
              <StoryMedia
                key={`${poster ? sh?.id : d.media_url}-${replay}`}
                media={isVideo && !poster ? { kind: "video", src: d.media_url } : { kind: "image", src: (poster ? sh?.poster_url || sh?.gallery?.[0] : d.media_url) as string }}
                title={d.title || sh?.title || ""}
                active
                paused={false}
                durationMs={d.duration_ms}
                onProgress={() => {}}
                onEnded={() => {}}
              />
              <div className={styles.storyPreviewShade} />
              <div className={styles.storyPreviewText}>
                {(d.title || (poster && sh?.title)) && <strong>{d.title || sh?.title}</strong>}
                {d.description && <span>{d.description}</span>}
                {sh && <em>Выбрать места</em>}
              </div>
            </>
          ) : (
            <div className={styles.mediaEmpty}>{poster ? "Выберите спектакль" : "Загрузите файл"}</div>
          )}
        </div>
      </div>

      <div className={styles.saveBar}>
        <SaveStatus state={busyMedia ? "clean" : state} detail={err} />
        {err && state !== "error" && <p className={styles.fieldError} role="alert" data-testid="story-error">{err}</p>}
        <div className={styles.formActions}>
          <Button type="submit" fixed loading={state === "saving"} busyLabel="Сохраняем…" disabled={busyMedia || state === "saving" || state === "saved"} data-testid="story-save">
            {state === "saving" ? "Сохраняем…" : state === "saved" ? "Сохранено" : "Сохранить"}
          </Button>
          <Button type="button" variant="secondary" onClick={() => void tryClose()} disabled={state === "saving"} data-testid="story-cancel">Отмена</Button>
        </div>
      </div>
    </form>
  );
}
