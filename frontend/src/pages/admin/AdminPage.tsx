import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../api/client";
import type { ShowInput, ShowWithPerformances } from "../../api/types";
import { useBackOverride } from "../../components/Layout/BackContext";
import Button from "../../components/ui/Button";
import Icon from "../../components/ui/Icon";
import PageHeader from "../../components/ui/PageHeader";
import { EmptyState, ErrorState, Skeleton } from "../../components/ui/States";
import { useAsync } from "../../hooks/useAsync";
import { haptic } from "../../telegram/webapp";
import { formatDateTime } from "../../utils/format";
import { copyText, showDeepLink } from "../../utils/links";
import { upcoming } from "../../utils/shows";
import { EMPTY_SHOW, toInput } from "./adminUtils";
import PerformanceManager from "./PerformanceManager";
import PosterThumb from "./PosterThumb";
import ShowForm from "./ShowForm";
import styles from "./admin.module.css";

// Какой экран админки открыт: список, создание или редактирование
type View = { mode: "list" } | { mode: "create" } | { mode: "edit"; id: number };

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
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "error" } | null>(null);

  // Форма создания/редактирования — это не отдельный адрес: «Назад» возвращает к списку, а не уводит из кабинета
  useBackOverride(
    view.mode !== "list"
      ? () => {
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

  const save = async (data: ShowInput) => {
    setSaving(true);
    try {
      if (view.mode === "edit") {
        await api.admin.updateShow(view.id, data);
        notify("Изменения сохранены", "ok");
      } else {
        const created = await api.admin.createShow(data);
        notify("Спектакль создан. Теперь добавьте сеансы.", "ok");
        setView({ mode: "edit", id: created.id }); // сразу к сеансам
      }
      shows.reload();
    } catch (err) {
      notify((err as Error).message, "error");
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

  const copyLink = async (show: ShowWithPerformances) => {
    const link = showDeepLink(show.id);
    if (!link) return notify("Укажите VITE_BOT_USERNAME в .env, чтобы получать ссылки", "error");
    const ok = await copyText(link);
    notify(ok ? `Ссылка скопирована: ${link}` : link, ok ? "ok" : "error");
  };

  const banner = message && (
    <p className={`${styles.banner} ${message.tone === "ok" ? styles.ok : styles.error}`} role="status">
      {message.text}
      <button onClick={() => setMessage(null)} aria-label="Скрыть">
        ×
      </button>
    </p>
  );

  // ---------- Создание / редактирование ----------
  if (view.mode !== "list") {
    const back = () => {
      setView({ mode: "list" });
      setMessage(null);
    };
    if (view.mode === "edit" && !editing) {
      return (
        <div className="page">
          {shows.loading ? <Skeleton height={300} /> : <EmptyState title="Спектакль не найден" action={<Button onClick={back}>К списку</Button>} />}
        </div>
      );
    }
    return (
      <div className="page">
        <PageHeader title={editing ? editing.title : "Новый спектакль"} subtitle={editing ? `ID ${editing.id}` : undefined} />
        {banner}
        <ShowForm
          key={editing?.id ?? "new"} // новый key = форма сбрасывается при смене спектакля
          initial={editing ? toInput(editing) : EMPTY_SHOW}
          submitLabel={editing ? "Сохранить" : "Создать спектакль"}
          saving={saving}
          onSubmit={save}
          onCancel={back}
        />
        {editing && (
          <PerformanceManager
            showId={editing.id}
            performances={editing.performances}
            onChanged={shows.reload}
            onMessage={notify}
          />
        )}
      </div>
    );
  }

  // ---------- Список ----------
  return (
    <div className="page">
      <PageHeader
        title="Кабинет"
        subtitle={`Здравствуйте, ${auth.data?.first_name}! Изменения сразу видны зрителям.`}
        action={
          <div className={styles.headActions}>
            <Button size="sm" variant="secondary" onClick={() => navigate("/")} data-testid="preview-app">
              <Icon name="eye" size={14} /> Просмотр приложения
            </Button>
            <Button size="sm" onClick={() => setView({ mode: "create" })}>
              <Icon name="plus" size={14} /> Спектакль
            </Button>
          </div>
        }
      />
      {banner}

      {shows.loading && <Skeleton height={120} />}
      {shows.error && <ErrorState error={shows.error} onRetry={shows.reload} />}

      <ul className={styles.showList}>
        {list.map((s) => {
          const next = upcoming(s.performances)[0];
          return (
            <li key={s.id} className={`${styles.showItem} ${s.is_active ? "" : styles.hidden}`}>
              <PosterThumb src={s.poster_url} title={s.title} />
              <div className={styles.showInfo}>
                <strong>{s.title}</strong>
                <span className="muted small">
                  ID {s.id} · {s.is_active ? "на витрине" : "скрыт"} ·{" "}
                  {next ? `ближайший: ${formatDateTime(next.starts_at)}` : "нет будущих сеансов"}
                </span>
              </div>
              <div className={styles.showActions}>
                <button className={styles.iconBtn} onClick={() => setView({ mode: "edit", id: s.id })} aria-label="Изменить">
                  <Icon name="edit" size={18} />
                </button>
                <button className={styles.iconBtn} onClick={() => toggleVisible(s)} aria-label={s.is_active ? "Скрыть" : "Показать"}>
                  <Icon name={s.is_active ? "eye" : "eyeOff"} size={18} />
                </button>
                <button className={styles.iconBtn} onClick={() => copyLink(s)} aria-label="Скопировать ссылку для поста">
                  <Icon name="copy" size={18} />
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <p className="muted small" style={{ marginTop: 16 }}>
        <Icon name="edit" size={12} /> изменить · <Icon name="eye" size={12} /> скрыть/показать ·{" "}
        <Icon name="copy" size={12} /> ссылка для поста в канале
      </p>
    </div>
  );
}
