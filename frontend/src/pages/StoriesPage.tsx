import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import type { Performance, Show } from "../api/types";
import BrandLoader from "../components/BrandLoader/BrandLoader";
import SessionSheet from "../components/SessionSheet/SessionSheet";
import StoryMedia, { safeVideoUrl, type StoryMediaSource } from "../components/StoryMedia/StoryMedia";
import Badges from "../components/ui/Badges";
import Button from "../components/ui/Button";
import FitTitle from "../components/ui/FitTitle";
import Icon from "../components/ui/Icon";
import { EmptyState } from "../components/ui/States";
import { config } from "../config";
import { useAsync } from "../hooks/useAsync";
import { useRole } from "../hooks/useRole";
import { haptic } from "../telegram/webapp";
import { bootDone, markBootDone } from "../utils/boot";
import { formatDayMonth, formatPrice, formatTime, formatWeekday } from "../utils/format";
import { isBuyable, showBadges, upcoming } from "../utils/shows";
import { isExternalSale } from "../utils/sales";
import styles from "./StoriesPage.module.css";

const HOLD_MS = 220; // дольше — это удержание (пауза), а не касание
const SWIPE_PX = 50;
const TAP_SLOP_PX = 10;
const STORE_KEY = "stories.active";

/** Активная история запоминается по ID спектакля: возврат со страницы спектакля/оформления открывает ту же историю */
let activeId: number | null = null;
function readActive(): number | null {
  if (activeId != null) return activeId;
  try {
    const v = Number(sessionStorage.getItem(STORE_KEY));
    return v > 0 ? v : null;
  } catch {
    return null;
  }
}
function writeActive(id: number) {
  activeId = id;
  try {
    sessionStorage.setItem(STORE_KEY, String(id));
  } catch {
    /* хранилище может быть недоступно — не критично */
  }
}

/** Источник медиа истории: ролик (если он задан и безопасен), иначе афиша, иначе первое фото из галереи */
export function storyMediaFor(show: Pick<Show, "poster_url" | "gallery" | "trailer_url">): StoryMediaSource | null {
  const poster = show.poster_url?.trim() || show.gallery?.find((g) => g?.trim()) || "";
  const video = safeVideoUrl(show.trailer_url);
  if (video) return { kind: "video", src: video, poster };
  return poster ? { kind: "image", src: poster } : null;
}

/**
 * Главный экран: полноэкранные «истории» по реальным спектаклям. Всё поверх медиа, без карточек под картинкой.
 * Касание справа/слева, свайп, удержание = пауза, автопереход по концу истории; один тонкий индикатор внизу.
 */
export default function StoriesPage() {
  const navigate = useNavigate();
  const role = useRole();
  const { data, loading, error, reload } = useAsync(() => api.getShows(), []);

  const shows = useMemo(
    () =>
      [...(data ?? [])].sort((a, b) => {
        if (!a.next_date) return 1;
        if (!b.next_date) return -1;
        return a.next_date.localeCompare(b.next_date) || a.sort_order - b.sort_order;
      }),
    [data],
  );

  const [index, setIndex] = useState(0);
  const [nonce, setNonce] = useState(0); // «заново» для текущей истории (назад с первой)
  const [held, setHeld] = useState(false);
  const [hidden, setHidden] = useState(typeof document !== "undefined" && document.visibilityState === "hidden");
  const [sheet, setSheet] = useState<{ show: Show; sessions: Performance[] } | null>(null);
  const [buying, setBuying] = useState(false);
  const [notice, setNotice] = useState("");
  const barRef = useRef<HTMLDivElement>(null);

  // Восстановить активную историю по ID (после возврата с другого экрана)
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || shows.length === 0) return;
    restored.current = true;
    const id = readActive();
    const i = shows.findIndex((s) => s.id === id);
    if (i > 0) setIndex(i);
  }, [shows]);

  useEffect(() => {
    if (!loading && !error) markBootDone();
  }, [loading, error]);

  const current = shows[Math.min(index, Math.max(0, shows.length - 1))];

  // Пауза, когда приложение скрыто или свёрнуто
  useEffect(() => {
    const onVis = () => setHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", onVis);
    };
  }, []);

  const setProgress = useCallback((p: number) => {
    if (barRef.current) barRef.current.style.transform = `scaleX(${p})`;
  }, []);

  const go = useCallback(
    (delta: 1 | -1) => {
      if (shows.length === 0) return;
      setNotice("");
      setProgress(0);
      if (delta === -1 && index === 0) {
        setNonce((n) => n + 1); // с первой истории «назад» = начать её заново
        return;
      }
      const nextIndex = (index + delta + shows.length) % shows.length;
      haptic.selection();
      writeActive(shows[nextIndex].id); // запоминаем по ID: возврат с другого экрана откроет эту же историю
      setIndex(nextIndex);
    },
    [shows.length, index, setProgress],
  );
  const next = useCallback(() => go(1), [go]);

  // ---------- Жесты ----------
  const g = useRef({ x: 0, y: 0, t: 0, timer: 0 as number | undefined, moved: false, held: false, id: -1 });
  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as Element).closest("[data-ctl]")) return; // кнопки не должны листать истории
    g.current = { x: e.clientX, y: e.clientY, t: Date.now(), timer: undefined, moved: false, held: false, id: e.pointerId };
    g.current.timer = window.setTimeout(() => {
      if (!g.current.moved) {
        g.current.held = true;
        setHeld(true);
      }
    }, HOLD_MS);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (e.pointerId !== g.current.id) return;
    if (Math.hypot(e.clientX - g.current.x, e.clientY - g.current.y) > TAP_SLOP_PX) {
      g.current.moved = true;
      window.clearTimeout(g.current.timer);
      if (g.current.held) {
        // Палец сначала подержали, потом повели в сторону: это уже свайп, а не пауза
        g.current.held = false;
        setHeld(false);
      }
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (e.pointerId !== g.current.id) return;
    g.current.id = -1;
    window.clearTimeout(g.current.timer);
    if (g.current.held) {
      setHeld(false); // отпустили после удержания: продолжаем, листать не нужно
      return;
    }
    const dx = e.clientX - g.current.x;
    const dy = e.clientY - g.current.y;
    if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.2) {
      go(dx < 0 ? 1 : -1);
      return;
    }
    if (Math.abs(dx) <= TAP_SLOP_PX && Math.abs(dy) <= TAP_SLOP_PX) {
      const w = (e.currentTarget as HTMLElement).getBoundingClientRect();
      go(e.clientX - w.left < w.width * 0.35 ? -1 : 1);
    }
  };
  const onPointerCancel = () => {
    window.clearTimeout(g.current.timer);
    g.current.id = -1;
    if (g.current.held) setHeld(false);
  };

  // ---------- Покупка: тот же внутренний путь, что и на странице спектакля ----------
  const goSeats = (show: Show, perf: Performance) => {
    setSheet(null);
    // Пункт «у оператора» в листе — явный выбор сеанса оператора: ведём на страницу спектакля с кнопкой «Купить у оператора»
    navigate(isExternalSale(perf) ? `/show/${show.id}` : `/booking/${show.id}?perf=${perf.id}`);
  };
  const onBuy = async () => {
    if (!current || buying) return;
    setNotice("");
    if (!config.purchasingEnabled) {
      navigate(`/show/${current.id}`); // продажа не включена: страница спектакля (без внешних сайтов)
      return;
    }
    setBuying(true);
    try {
      const full = await api.getShow(current.id);
      const sessions = upcoming(full.performances).filter(isBuyable).filter((p) => isExternalSale(p) || config.purchasingEnabled);
      if (sessions.length === 0) setNotice("Билетов на ближайшие сеансы нет.");
      else if (sessions.length === 1) {
        // Единственный сеанс у оператора: переход к нему только с явной кнопки «Купить у оператора» на странице спектакля
        if (isExternalSale(sessions[0])) navigate(`/show/${current.id}`);
        else goSeats(current, sessions[0]);
      } else setSheet({ show: current, sessions });
    } catch {
      setNotice("Не удалось загрузить сеансы. Попробуйте ещё раз.");
    } finally {
      setBuying(false);
    }
  };

  // ---------- Состояния ----------
  if (!bootDone() && (loading || error)) {
    return (
      <div className={styles.boot}>
        <BrandLoader error={error} onRetry={reload} />
      </div>
    );
  }
  if (loading) return <div className={styles.boot} aria-busy="true" />;
  if (error || !current) {
    return (
      <div className="page">
        <EmptyState
          title={error ? "Не удалось загрузить афишу" : "Пока пусто"}
          text={error ? "Проверьте соединение и попробуйте ещё раз." : "Новые спектакли появятся совсем скоро."}
          action={<Button onClick={error ? reload : () => navigate("/catalogue")}>{error ? "Повторить" : "Галерея"}</Button>}
        />
      </div>
    );
  }

  const hasTickets = current.price_from != null;
  const paused = held || hidden || !!sheet;
  const when = current.next_date
    ? `${formatDayMonth(current.next_date)} · ${formatWeekday(current.next_date)}, ${formatTime(current.next_date)}`
    : "";

  return (
    <div
      className={styles.stage}
      data-testid="stories"
      data-show-id={current.id}
      data-index={index}
      data-paused={paused ? "1" : "0"}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      <StoryMedia
        key={`${current.id}-${nonce}`}
        media={storyMediaFor(current)}
        title={current.title}
        active
        paused={paused}
        durationMs={config.storyImageMs}
        onProgress={setProgress}
        onEnded={next}
      />
      <div className={styles.shade} aria-hidden="true" />

      <div className={styles.top} data-ctl>
        {role === "admin" ? (
          <button type="button" className={styles.manage} onClick={() => navigate("/admin")} data-testid="admin-entry">
            <Icon name="edit" size={13} /> Управление
          </button>
        ) : (
          <span />
        )}
        <Button variant="light" onClick={() => navigate("/catalogue")} data-testid="gallery" className={styles.gallery}>
          Галерея
        </Button>
      </div>

      <div className={styles.info}>
        <Badges items={showBadges(current)} />
        <FitTitle as="h1" className={styles.title} max={22}>
          {current.title}
        </FitTitle>
        <p className={styles.meta} data-testid="story-meta">
          {[when, hasTickets ? `от ${formatPrice(current.price_from!)}` : ""].filter(Boolean).join(" · ") || `${current.age_rating}+`}
        </p>
        {notice && (
          <p className={styles.notice} role="alert" data-ctl>
            {notice}
          </p>
        )}
        <div data-ctl>
          <Button block disabled={!hasTickets} loading={buying} onClick={onBuy} data-testid="story-buy">
            {hasTickets ? "Выбрать места" : "Скоро в продаже"}
          </Button>
        </div>
      </div>

      {/* Единственный индикатор — тонкая линия внизу экрана: реальный прогресс текущей истории */}
      <div className={styles.progress} aria-hidden="true">
        <div ref={barRef} className={styles.bar} data-testid="story-bar" />
      </div>

      {sheet && (
        <div data-ctl onPointerDown={(e) => e.stopPropagation()}>
          <SessionSheet title={sheet.show.title} sessions={sheet.sessions} onPick={(p) => goSeats(sheet.show, p)} onClose={() => setSheet(null)} />
        </div>
      )}
    </div>
  );
}
