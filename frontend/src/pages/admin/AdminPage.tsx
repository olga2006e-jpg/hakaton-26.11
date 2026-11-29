import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../api/client";
import type { ShowInput, ShowWithPerformances } from "../../api/types";
import { useBackOverride } from "../../components/Layout/BackContext";
import Button from "../../components/ui/Button";
import Icon from "../../components/ui/Icon";
import PageHeader from "../../components/ui/PageHeader";
import { EmptyState, ErrorState, Skeleton } from "../../components/ui/States";
import { useAsync } from "../../hooks/useAsync";
import { confirmLeave } from "../../hooks/useUnsavedGuard";
import { confirmAction, haptic } from "../../telegram/webapp";
import { formatDateTime } from "../../utils/format";
import { copyText, showDeepLink } from "../../utils/links";
import { upcoming } from "../../utils/shows";
import { EMPTY_SHOW, toInput } from "./adminUtils";
import PromosPanel from "./PromosPanel";
import PublicationsPanel from "./PublicationsPanel";
import SessionsPanel from "./SessionsPanel";
import StoriesPanel from "./StoriesPanel";
import PosterThumb from "./PosterThumb";
import ShowForm from "./ShowForm";
import styles from "./admin.module.css";

// Какой экран админки открыт: список, создание или редактирование
type View = { mode: "list" } | { mode: "create" } | { mode: "edit"; id: number; group?: "media" };
type Tab = "shows" | "stories" | "sessions" | "media" | "promos" | "publications";
const TABS: { id: Tab; label: string }[] = [
  { id: "shows", label: "Спектакли" },
  { id: "stories", label: "Истории" },
  { id: "sessions", label: "Сеансы" },
  { id: "media", label: "Медиа" },
  { id: "promos", label: "Промокоды" },
  { id: "publications", label: "Публикации" },
];

/**
 * Личный кабинет сотрудника. Открывается по ?startapp=admin.
 * Права проверяет backend: подпись initData + Telegram ID в ADMIN_IDS.
 */
export default function AdminPage() {
  const navigate = useNavigate();
  const auth = useAsync(() => api.authTelegram(), []);
  const isAdmin = !!auth.data?.is_admin;
  const shows = useAsync(() => (isAdmin ? api.admin.getShows() : Promise.resolve([])), [isAdmin]);

  const [view, setView] = useState<View>({ mode: "list" });
  // Раздел кабинета запоминается на время сеанса: возврат из «Просмотр приложения» открывает тот же раздел
  const [tab, setTabState] = useState<Tab>(() => {
    try {
      const t = sessionStorage.getItem("admin.tab") as Tab | null;
      return t && TABS.some((x) => x.id === t) ? t : "shows";
    } catch {
      return "shows";
    }
  });
  const setTab = (t: Tab) => {
    setTabState(t);
    try {
      sessionStorage.setItem("admin.tab", t);
    } catch {
      /* хранилище недоступно — не критично */
    }
  };
  const [sessionsShow, setSessionsShow] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [dupBusy, setDupBusy] = useState<number | null>(null);
  const dirty = useRef(false); // в открытой форме есть несохранённые изменения
  const setDirty = (v: boolean) => {
    dirty.current = v;
  };
  const goTab = async (t: Tab) => {
    if (t === tab) return;
    if (!(await confirmLeave(dirty.current))) return;
    setDirty(false);
    haptic.selection();
    setTab(t);
  };
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "error" } | null>(null);

  // Форма создания/редактирования — это не отдельный адрес: «Назад» возвращает к списку, а не уводит из кабинета
  useBackOverride(
    view.mode !== "list"
      ? async () => {
          if (!(await confirmLeave(dirty.current))) return;
          setDirty(false);
          setView({ mode: "list" });
          setMessage(null);
        }
      : null,
  );

  const notify = (text: string, tone: "ok" | "error") => {
    setMessage({ text, tone });
    haptic.notify(tone === "ok" ? "success" : "error");
  };

  // ---------- Проверка доступа ----------
  if (auth.loading) {
    return (
      <div className="page">
        <PageHeader title="Кабинет" subtitle="Проверяем доступ…" />
        <Skeleton height={80} />
      </div>
    );
  }
  if (auth.error) {
    return (
      <div className="page">
        <EmptyState
          icon="lock"
          title="Не удалось войти"
          text={`${auth.error.message}. Откройте кабинет из Telegram по ссылке ?startapp=admin.`}
        />
      </div>
    );
  }
  if (!isAdmin) {
    return (
      <div className="page">
        <EmptyState
          icon="lock"
          title="Только для сотрудников"
          text={
            <>
              Ваш Telegram ID: <b>{auth.data?.telegram_id}</b>. Отправьте его администратору, чтобы получить доступ.
            </>
          }
        />
      </div>
    );
  }

  const list: ShowWithPerformances[] = shows.data ?? [];
  const editing = view.mode === "edit" ? list.find((s) => s.id === view.id) : undefined;

  const save = async (data: ShowInput): Promise<boolean> => {
    setSaving(true);
    try {
      if (view.mode === "edit") {
        await api.admin.updateShow(view.id, data);
        notify("Изменения сохранены", "ok");
      } else {
        const created = await api.admin.createShow(data);
        notify("Спектакль создан. Теперь добавьте сеансы.", "ok");
        setDirty(false);
        setView({ mode: "edit", id: created.id }); // сразу к сеансам
      }
      shows.reload();
      return true;
    } catch (err) {
      notify((err as Error).message, "error");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const toggleVisible = async (show: ShowWithPerformances) => {
    try {
      await api.admin.updateShow(show.id, { ...toInput(show), is_active: !show.is_active });
      notify(show.is_active ? "Спектакль скрыт с витрины" : "Спектакль снова на витрине", "ok");
      shows.reload();
    } catch (err) {
      notify((err as Error).message, "error");
    }
  };

  // Копия спектакля — только с подтверждением, всегда скрытый черновик; пока запрос идёт, кнопка заблокирована (двойной тап не создаст вторую копию)
  const duplicateShow = async (show: ShowWithPerformances) => {
    if (dupBusy !== null) return;
    if (!(await confirmAction(`Создать копию спектакля «${show.title}»? Копия будет скрытым черновиком без сеансов — на витрине она не появится, пока вы её не покажете.`))) return;
    setDupBusy(show.id);
    try {
      const copy = await api.admin.duplicateShow(show.id);
      notify(`Копия создана как скрытый черновик: «${copy.title}». Сеансы добавьте отдельно.`, "ok");
      shows.reload();
    } catch (err) {
      notify((err as Error).message, "error");
    } finally {
      setDupBusy(null);
    }
  };

  const copyLink = async (show: ShowWithPerformances) => {
    const link = showDeepLink(show.id);
    if (!link) return notify("Укажите VITE_BOT_USERNAME в .env, чтобы получать ссылки", "error");
    const ok = await copyText(link);
    notify(ok ? `Ссылка скопирована: ${link}` : link, ok ? "ok" : "error");
  };

  const banner = message && (
    <p className={`${styles.banner} ${message.tone === "ok" ? styles.ok : styles.error}`} role="status" data-testid="banner">
      <span>{message.text}</span>
      <button onClick={() => setMessage(null)} aria-label="Скрыть">
        ×
      </button>
    </p>
  );

  // ---------- Создание / редактирование спектакля ----------
  if (view.mode !== "list") {
    const back = async () => {
      if (!(await confirmLeave(dirty.current))) return;
      setDirty(false);
      setView({ mode: "list" });
      setMessage(null);
    };
    if (view.mode === "edit" && !editing) {
      return (
        <div className={`page ${styles.admin}`}>
          {shows.loading ? <Skeleton height={300} /> : <EmptyState title="Спектакль не найден" action={<Button onClick={back}>К списку</Button>} />}
        </div>
      );
    }
    return (
      <div className={`page ${styles.admin}`}>
        <PageHeader title={editing ? editing.title : "Новый спектакль"} subtitle={editing ? `№ ${editing.id}` : undefined} />
        {banner}
        <ShowForm
          key={`${editing?.id ?? "new"}-${view.mode === "edit" ? view.group ?? "" : ""}`} // новый key = форма сбрасывается при смене спектакля
          initial={editing ? toInput(editing) : EMPTY_SHOW}
          submitLabel={editing ? "Сохранить" : "Создать спектакль"}
          saving={saving}
          onSubmit={save}
          onDirtyChange={setDirty}
          onCancel={back}
          openGroup={view.mode === "edit" ? view.group ?? "basic" : "basic"}
          onSessions={
            editing
              ? () => {
                  setSessionsShow(editing.id);
                  setTab("sessions");
                  back();
                }
              : undefined
          }
        />
      </div>
    );
  }

  // ---------- Разделы кабинета ----------
  return (
    <div className={`page ${styles.admin}`}>
      <div className={styles.previewRow}>
        <button type="button" className={styles.previewLink} onClick={() => navigate("/")} data-testid="preview-app">
          <Icon name="eye" size={18} /> Просмотр приложения
        </button>
      </div>
      <PageHeader title="Кабинет" subtitle={`${auth.data?.first_name ? `Здравствуйте, ${auth.data.first_name}!` : "Здравствуйте!"} Изменения сразу видны зрителям.`} />
      {banner}

      <div className={styles.tabs} role="tablist" aria-label="Разделы кабинета">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`${styles.tab} ${tab === t.id ? styles.tabActive : ""}`} onClick={() => void goTab(t.id)} data-testid={`tab-${t.id}`}>
            {t.label}
          </button>
        ))}
      </div>

      {shows.loading && !shows.data && <Skeleton height={120} />}
      {shows.error && <ErrorState error={shows.error} onRetry={shows.reload} />}

      {tab === "shows" && (
        <>
          <Button block onClick={() => setView({ mode: "create" })} data-testid="new-show">
            <Icon name="plus" size={16} /> Новый спектакль
          </Button>
          <ul className={styles.showList}>
            {list.map((s) => {
              const next = upcoming(s.performances)[0];
              return (
                <li key={s.id} className={`${styles.showItem} ${s.is_active ? "" : styles.hidden}`} data-testid="admin-show">
                  <PosterThumb src={s.poster_url} title={s.title} />
                  <div className={styles.showInfo}>
                    <strong>{s.title}</strong>
                    <span className={styles.sessionMeta}>
                      № {s.id} · {s.is_active ? "на витрине" : "скрыт"}
                    </span>
                    <span className={styles.sessionMeta}>{next ? `Ближайший: ${formatDateTime(next.starts_at)}` : "Нет будущих сеансов"}</span>
                  </div>
                  <div className={styles.showActions}>
                    <button className={styles.iconBtn} onClick={() => setView({ mode: "edit", id: s.id })} aria-label={`Изменить: ${s.title}`} data-testid="edit-show">
                      <Icon name="edit" size={18} />
                    </button>
                    <button className={styles.iconBtn} onClick={() => toggleVisible(s)} aria-label={s.is_active ? `Скрыть: ${s.title}` : `Показать: ${s.title}`}>
                      <Icon name={s.is_active ? "eye" : "eyeOff"} size={18} />
                    </button>
                    <button className={styles.iconBtn} onClick={() => copyLink(s)} aria-label={`Скопировать ссылку на спектакль: ${s.title}`} data-testid="copy-show-link">
                      <Icon name="share" size={18} />
                    </button>
                    <button className={styles.iconBtn} disabled={dupBusy !== null} onClick={() => duplicateShow(s)} aria-label={`Создать копию спектакля: ${s.title}`} data-testid="duplicate-show">
                      <Icon name="copy" size={18} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {tab === "stories" && shows.data && <StoriesPanel shows={list} onMessage={notify} onDirtyChange={setDirty} />}

      {tab === "sessions" && shows.data && <SessionsPanel shows={list} initialShowId={sessionsShow} onShowChange={setSessionsShow} onChanged={shows.reload} onMessage={notify} />}

      {tab === "media" && (
        <ul className={styles.showList} data-testid="media-list">
          {list.map((s) => (
            <li key={s.id} className={styles.showItem}>
              <PosterThumb src={s.poster_url} title={s.title} />
              <div className={styles.showInfo}>
                <strong>{s.title}</strong>
                <span className={styles.sessionMeta}>
                  Афиша: {s.poster_url ? "есть" : "нет"} · Фото: {s.gallery.length} · Ролик: {s.trailer_url ? "есть" : "нет"}
                </span>
              </div>
              <div className={styles.showActions}>
                <button className={styles.tool} onClick={() => setView({ mode: "edit", id: s.id, group: "media" })} data-testid="edit-media">
                  <Icon name="edit" size={16} /> Изменить
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {tab === "promos" && shows.data && <PromosPanel shows={list} onMessage={notify} />}

      {tab === "publications" && shows.data && <PublicationsPanel shows={list} onMessage={notify} />}
    </div>
  );
}
