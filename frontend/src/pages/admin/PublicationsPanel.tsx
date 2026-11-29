import { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api } from "../../api/client";
import type { PublicationConfig, PublicationContent, PublicationEntity, PublicationNormalized, PublicationSaved, ShowWithPerformances } from "../../api/types";
import PostPreview from "../../components/RichEditor/PostPreview";
import RichEditor from "../../components/RichEditor/RichEditor";
import Button from "../../components/ui/Button";
import Icon from "../../components/ui/Icon";
import { useAsync } from "../../hooks/useAsync";
import { confirmAction, haptic } from "../../telegram/webapp";
import { formatLongDateTime } from "../../utils/format";
import { copyText } from "../../utils/links";
import { upcoming } from "../../utils/shows";
import type { RichValue } from "../../utils/richText";
import styles from "./admin.module.css";

const TYPES = ["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm"];
const DEFAULT_BUTTON = "Купить билет";
const MAX_BUTTON = 64;
const COMPACT_KEY = "admin.pub.compact";
const readCompact = () => {
  try {
    return sessionStorage.getItem(COMPACT_KEY) !== "0"; // по умолчанию включён
  } catch {
    return true;
  }
};
const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`);
const EMPTY: RichValue = { text: "", entities: [] };

/** Публикация в канал для сотрудника без технических навыков: визуальный редактор, подпись кнопки, предпросмотр как в Telegram, черновики. */
export default function PublicationsPanel({ shows, onMessage }: { shows: ShowWithPerformances[]; onMessage: (t: string, tone: "ok" | "error") => void }) {
  const cfg = useAsync<PublicationConfig | null>(() => api.admin.publications.config().catch(() => null), []);
  const saved = useAsync<PublicationSaved[]>(() => api.admin.publications.drafts.list().catch(() => []), []);
  const [showId, setShowId] = useState<number | null>(shows[0]?.id ?? null);
  const [perfId, setPerfId] = useState<number | null>(null);
  const [compact, setCompactState] = useState(readCompact);
  const [val, setVal] = useState<RichValue>(EMPTY); // то, что сейчас в редакторе
  const [initial, setInitial] = useState<RichValue>(EMPTY); // что подставить в редактор при смене rev
  const [rev, setRev] = useState(0);
  const [buttonText, setButtonText] = useState("");
  const [media, setMedia] = useState("");
  const [draftId, setDraftId] = useState<number | null>(null);
  const [norm, setNorm] = useState<{ key: string; res: PublicationNormalized } | null>(null);
  const [normFail, setNormFail] = useState("");
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  const [busy, setBusy] = useState<"draft" | "publish" | "test" | "upload" | "save" | null>(null);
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
  const sessions = useMemo(() => {
    const list = upcoming(show?.performances);
    const cur = perfId ? show?.performances.find((p) => p.id === perfId) : undefined;
    return cur && !list.some((p) => p.id === cur.id) ? [cur, ...list] : list; // сеанс из открытого черновика мог уже пройти
  }, [show, perfId]);

  const setContent = (v: RichValue) => {
    setInitial(v);
    setVal(v);
    setRev((r) => r + 1);
  };
  const content = (): PublicationContent => ({ show_id: showId ?? 0, performance_id: perfId, text: val.text, entities: val.entities as PublicationEntity[], button_text: buttonText.trim() || null, media_url: media || null, compact });
  const inputKey = JSON.stringify([showId, perfId, compact, val, buttonText.trim(), media]);

  // Любое изменение выбора/текста/кнопки/медиа — это уже другая публикация: новый ключ, прежний результат сбрасывается
  useEffect(() => {
    key.current = newKey();
    setDone("");
  }, [inputKey]);

  // Проверка на сервере теми же правилами, что и при отправке: итоговый текст, entities, подпись и ссылка кнопки
  useEffect(() => {
    if (!showId || !val.text) {
      setNorm(null);
      setNormFail("");
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      api.admin.publications
        .normalize(content())
        .then((res) => live && (setNorm({ key: inputKey, res }), setNormFail("")))
        .catch((e) => live && (setNorm(null), setNormFail((e as Error).message)));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputKey]);
  const fresh = norm && norm.key === inputKey ? norm.res : null;
  const errors = fresh ? fresh.errors : [];
  const shown = fresh && !fresh.errors.length ? { text: fresh.text, entities: fresh.entities } : val; // предпросмотр = итоговая нагрузка Bot API
  const label = (fresh?.button_text ?? (buttonText.trim() || cfg.data?.button_text || DEFAULT_BUTTON)) || DEFAULT_BUTTON;
  const link = fresh?.link ?? "";
  const labelLen = [...buttonText.trim()].length;
  const labelErr = labelLen > MAX_BUTTON ? `Подпись кнопки слишком длинная: ${labelLen} из ${MAX_BUTTON} знаков.` : "";
  const allErrors = [...errors, ...(!fresh && labelErr ? [labelErr] : []), ...(normFail ? [normFail] : [])];
  const ready = !!val.text && !!fresh && allErrors.length === 0;

  const changeShow = (id: number) => {
    setShowId(id);
    setPerfId(null);
    setContent(EMPTY);
    setMedia("");
    setButtonText("");
    setDraftId(null);
    setError("");
  };
  const setCompact = (v: boolean) => {
    setCompactState(v);
    try {
      sessionStorage.setItem(COMPACT_KEY, v ? "1" : "0");
    } catch {
      /* не критично */
    }
  };

  const makeDraft = async () => {
    if (!showId) return;
    if (val.text && !(await confirmAction("Заменить текст в редакторе составленным автоматически?"))) return;
    setBusy("draft");
    setError("");
    try {
      const d = await api.admin.publications.draft(showId, perfId, compact);
      setContent({ text: d.text, entities: d.entities ?? [] });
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

  const saveDraft = async () => {
    if (!showId || busy) return;
    setBusy("save");
    setError("");
    try {
      const d = await api.admin.publications.drafts.save(content(), draftId);
      setDraftId(d.id);
      saved.reload();
      onMessage("Черновик сохранён", "ok");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const openDraft = (d: PublicationSaved) => {
    setShowId(d.show_id);
    setPerfId(d.performance_id);
    setCompactState(d.compact);
    setButtonText(d.button_text && d.button_text !== DEFAULT_BUTTON ? d.button_text : "");
    setMedia(d.media_url ?? "");
    setDraftId(d.id);
    setContent({ text: d.text, entities: d.entities });
    setError("");
    setTab("edit");
  };
  const removeDraft = async (d: PublicationSaved) => {
    if (!(await confirmAction("Удалить черновик?"))) return;
    try {
      await api.admin.publications.drafts.remove(d.id);
      if (draftId === d.id) setDraftId(null);
      saved.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const sendTest = async () => {
    if (!showId || !ready || busy) return;
    setBusy("test");
    setError("");
    try {
      await api.admin.publications.publish({ ...content(), idempotency_key: newKey(), target: "me" });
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
    if (!showId || !ready || busy) return;
    if (!(await confirmAction("Опубликовать пост в канале? Он сразу станет виден подписчикам, отменить отправку нельзя."))) return;
    setBusy("publish");
    setError("");
    try {
      const r = await api.admin.publications.publish({ ...content(), idempotency_key: key.current });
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
    const ok = await copyText(shown.text);
    onMessage(ok ? "Текст скопирован без форматирования. Кнопки в нём нет — её добавляет только публикация из кабинета." : "Не удалось скопировать — выделите текст вручную", ok ? "ok" : "error");
  };
  const copyButtonLink = async () => {
    const ok = link ? await copyText(link) : false; // ровно та ссылка, что в кнопке
    onMessage(ok ? "Ссылка скопирована" : "Не удалось скопировать ссылку", ok ? "ok" : "error");
  };

  if (shows.length === 0) return <p className={styles.hint}>Сначала создайте спектакль.</p>;
  const c = cfg.data;
  const canPublish = !!c && (c.dry_run || (c.channel_configured && c.bot_configured && c.link_configured));
  const limit = fresh?.limit ?? (media ? 1024 : 4096);
  const length = fresh?.length ?? val.text.length;
  const errorList = allErrors.length > 0 && (
    <ul className={styles.pubErrors} role="alert" data-testid="pub-errors">
      {allErrors.map((e) => <li key={e}>{e}</li>)}
    </ul>
  );

  return (
    <div className={styles.pubWrap} data-testid="publications-panel">
      <div className={styles.pubTabs} role="tablist" aria-label="Редактор и предпросмотр">
        <button role="tab" aria-selected={tab === "edit"} className={`${styles.pubTab} ${tab === "edit" ? styles.pubTabOn : ""}`} onClick={() => setTab("edit")} data-testid="pub-tab-edit">Редактор</button>
        <button role="tab" aria-selected={tab === "preview"} className={`${styles.pubTab} ${tab === "preview" ? styles.pubTabOn : ""}`} onClick={() => setTab("preview")} data-testid="pub-tab-preview">Предпросмотр</button>
      </div>
      <div className={styles.pubGrid}>
        <div className={styles.pubCol} data-hidden={tab !== "edit"} data-testid="pub-col-edit">
          <ol className={styles.steps}>
            <li className={styles.step}>
              <h2 className={styles.stepTitle}>Спектакль</h2>
              <label className={styles.field}>
                <select value={showId ?? ""} onChange={(e) => changeShow(Number(e.target.value))} aria-label="Спектакль" data-testid="pub-show">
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
              <p className={styles.hint}>Необязательно. Если выбрать сеанс, кнопка откроет именно его; без сеанса — страницу спектакля с расписанием. Подпись кнопки адрес не меняет.</p>
              {perfId && (
                <label className={styles.checkRow}>
                  <input type="checkbox" checked={compact} onChange={(e) => setCompact(e.target.checked)} data-testid="pub-compact" /> Компактный режим
                </label>
              )}
            </li>

            <li className={styles.step}>
              <h2 className={styles.stepTitle}>Текст поста</h2>
              <div className={styles.mediaActions}>
                <Button variant="secondary" onClick={makeDraft} loading={busy === "draft"} data-testid="pub-draft">
                  {val.text ? "Составить заново" : "Составить текст"}
                </Button>
              </div>
              <RichEditor initial={initial} rev={rev} onChange={setVal} placeholder="Напишите текст или нажмите «Составить текст»" />
              <small className={`${styles.hint} ${length > limit ? styles.over : ""}`} data-testid="pub-count">{length} из {limit} знаков{media ? " (с фото или видео — не больше 1024)" : ""}</small>
              {errorList}
            </li>

            <li className={styles.step}>
              <h2 className={styles.stepTitle}>Подпись кнопки</h2>
              <label className={styles.field}>
                <input
                  type="text"
                  value={buttonText}
                  onChange={(e) => setButtonText(e.target.value.replace(/[\r\n]+/g, " "))}
                  placeholder={c?.button_text || DEFAULT_BUTTON}
                  aria-label="Подпись кнопки"
                  maxLength={MAX_BUTTON + 20}
                  data-testid="pub-button-text"
                />
                <small className={styles.hint}>{labelLen} из {MAX_BUTTON}. Если оставить пустым — «{c?.button_text || DEFAULT_BUTTON}». Куда ведёт кнопка, определяют спектакль и сеанс, а не подпись.</small>
              </label>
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
              <h2 className={styles.stepTitle}>Черновики</h2>
              <div className={styles.mediaActions}>
                <button type="button" className={styles.tool} onClick={saveDraft} disabled={!val.text && !buttonText.trim()} data-testid="pub-save-draft">
                  {busy === "save" ? "Сохраняем…" : draftId ? "Сохранить изменения" : "Сохранить черновик"}
                </button>
                {draftId && (
                  <button type="button" className={styles.tool} onClick={() => setDraftId(null)} data-testid="pub-new-draft">Сохранить как новый</button>
                )}
              </div>
              {saved.data && saved.data.length > 0 ? (
                <ul className={styles.draftList} data-testid="pub-drafts">
                  {saved.data.map((d) => (
                    <li key={d.id} className={`${styles.draftItem} ${d.id === draftId ? styles.draftCur : ""}`} data-testid="pub-draft-item">
                      <button type="button" className={styles.draftOpen} onClick={() => openDraft(d)}>
                        <strong>{shows.find((s) => s.id === d.show_id)?.title ?? "Спектакль удалён"}</strong>
                        <span>{d.text.replace(/\s+/g, " ").slice(0, 70) || "Без текста"}</span>
                      </button>
                      <button type="button" className={styles.linkBtn} onClick={() => void removeDraft(d)} aria-label="Удалить черновик">Удалить</button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.hint}>Сохранённых черновиков пока нет.</p>
              )}
            </li>
          </ol>
        </div>

        <div className={styles.pubCol} data-hidden={tab !== "preview"} data-testid="pub-col-preview">
          <div className={styles.pubSticky}>
            <h2 className={styles.stepTitle2}>Так пост увидят в канале</h2>
            <PostPreview text={shown.text} entities={shown.entities as PublicationEntity[]} buttonText={label} media={media || undefined} />
            {link && <p className={styles.hint} data-testid="pub-link-url" style={{ wordBreak: "break-all" }}>{link}</p>}
            <p className={styles.hint} data-testid="pub-link">
              Кнопка откроет: {link ? (perfId ? `выбранный сеанс (${compact ? "компактное окно" : "обычное окно"})` : "страницу спектакля") : val.text ? "ссылка появится, когда на сервере указано имя бота" : "—"}. Ссылку в текст вставлять не нужно — она уже в кнопке.
            </p>
            {tab === "preview" && errorList}

            <h2 className={styles.stepTitle2}>Отправка</h2>
            {c && !canPublish && (
              <p className={styles.notice} role="note" data-testid="pub-config-note">
                Публикация в канал пока не настроена на сервере{!c.channel_configured ? " (не указан канал)" : !c.link_configured ? " (не указано имя бота)" : ""}.
              </p>
            )}
            {c?.dry_run && <p className={styles.notice} role="note">Тестовый режим: пост проверяется, но в канал не отправляется.</p>}

            <div className={styles.sendBlock}>
              <h3>1. Проверьте на себе</h3>
              <p className={styles.hint}>Бот пришлёт этот пост только вам в личные сообщения — ровно в таком виде, как увидят подписчики. В канал ничего не уходит.</p>
              <Button variant="secondary" onClick={sendTest} loading={busy === "test"} disabled={!ready || !c?.bot_configured || busy === "upload" || busy === "publish"} data-testid="pub-test">
                Отправить пробный пост мне
              </Button>
            </div>

            <div className={styles.sendBlock}>
              <h3>2. Опубликуйте в канале</h3>
              <p className={styles.hint}>Пост сразу появится в канале с кнопкой «{label}». Отменить отправку нельзя.</p>
              <Button onClick={publish} loading={busy === "publish"} disabled={!ready || !canPublish || !!done || busy === "upload" || busy === "test"} data-testid="pub-publish">
                Опубликовать в канале
              </Button>
            </div>

            <details className={styles.urlAlt}>
              <summary>Опубликовать вручную (без кнопки)</summary>
              <p className={styles.hint}>Если вставить скопированный текст в канал самостоятельно, он выйдет простым сообщением без форматирования. Кнопку добавляет только публикация из кабинета.</p>
              <div className={styles.formActions}>
                <Button variant="secondary" onClick={copyPostText} disabled={!val.text} data-testid="pub-copy">Скопировать текст</Button>
                <Button variant="secondary" onClick={copyButtonLink} disabled={!link} data-testid="pub-copy-link">Скопировать ссылку</Button>
              </div>
            </details>
            {done && <p className={`${styles.banner} ${styles.ok}`} role="status" data-testid="pub-done">{done}</p>}
            {error && <p className={styles.fieldError} role="alert" data-testid="pub-error">{error}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
