import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../../api/client";
import type { Performance, Show } from "../../api/types";
import { config } from "../../config";
import { useRole } from "../../hooks/useRole";
import { haptic } from "../../telegram/webapp";
import { formatDayMonth, formatPrice, formatTime, formatWeekday } from "../../utils/format";
import { isExternalSale } from "../../utils/sales";
import { isBuyable, showBadges, upcoming } from "../../utils/shows";
import SessionSheet from "../SessionSheet/SessionSheet";
import StoryMedia, { type StoryMediaSource } from "../StoryMedia/StoryMedia";
import Badges from "../ui/Badges";
import Button from "../ui/Button";
import FitTitle from "../ui/FitTitle";
import styles from "./StoryPlayer.module.css";

const HOLD_MS = 220; // дольше — это удержание (пауза), а не касание
const SWIPE_PX = 50;
const COMMIT_RATIO = 0.28; // отпустили дальше этой доли ширины — переход завершается
const COMMIT_VELOCITY = 0.45; // или быстрый бросок, px/мс
const SLIDE_MS = 260;
const reducedMotion = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const TAP_SLOP_PX = 10;
const STORE_KEY = "stories.active";

/** Активная история запоминается по ключу: возврат со страницы спектакля/оформления открывает ту же историю */
let activeKey: string | null = null;
function readActive(): string | null {
  if (activeKey != null) return activeKey;
  try {
    return sessionStorage.getItem(STORE_KEY) || null;
  } catch {
    return null;
  }
}
function writeActive(key: string) {
  activeKey = key;
  try {
    sessionStorage.setItem(STORE_KEY, key);
  } catch {
    /* хранилище может быть недоступно — не критично */
  }
}

/** Один элемент последовательности главного экрана (афиша спектакля, своё фото или своё видео) */
export interface StoryItem {
  key: string;
  kind: "poster" | "photo" | "video";
  title: string;
  description: string;
  media: StoryMediaSource | null;
  /** Длительность показа фото/афиши, мс (у видео — фактическая длина ролика) */
  durationMs: number;
  show: Show | null;
  performanceId: number | null;
}

interface Props {
  items: StoryItem[];
  /** Предпросмотр в кабинете: без перехода к покупке, вместо «Галерея» — «Закрыть» */
  preview?: boolean;
  onClose?: () => void;
  /** Первая история готова к показу (картинка загружена / у ролика есть кадр) */
  onReady?: () => void;
}

/**
 * Полноэкранные «истории». Касание справа/слева, свайп, удержание = пауза, автопереход, замкнутый цикл.
 * Одновременно смонтированы только текущая и следующая истории: следующая тихо подгружается, остальные плееры освобождены.
 * Тонкий индикатор стоит сразу под кнопкой «Выбрать места».
 */
export default function StoryPlayer({ items, preview = false, onClose, onReady }: Props) {
  const navigate = useNavigate();
  const role = useRole();
  const [index, setIndex] = useState(0);
  const [nonce, setNonce] = useState(0); // «заново» для текущей истории (назад с первой, единственная история)
  const [held, setHeld] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [hidden, setHidden] = useState(typeof document !== "undefined" && document.visibilityState === "hidden");
  const [sheet, setSheet] = useState<{ show: Show; sessions: Performance[] } | null>(null);
  const [buying, setBuying] = useState(false);
  const [notice, setNotice] = useState("");
  const barRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  // Соседний экран при n = 2 один и тот же: при свайпе назад он стоит слева, вперёд — справа
  const [side, setSide] = useState<1 | -1>(1);
  const n = items.length;

  // Восстановить активную историю по ключу (после возврата с другого экрана)
  const restored = useRef(false);
  useEffect(() => {
    if (preview || restored.current || n === 0) return;
    restored.current = true;
    const i = items.findIndex((s) => s.key === readActive());
    if (i > 0) setIndex(i);
  }, [items, n, preview]);

  const current = items[Math.min(index, Math.max(0, n - 1))];
  const nextItem = n > 1 ? items[(index + 1) % n] : null;
  const prevItem = n > 2 ? items[(index - 1 + n) % n] : null;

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
      if (n === 0) return;
      setNotice("");
      setProgress(0);
      setBuffering(false);
      const nextIndex = (index + delta + n) % n; // последовательность замкнута: после последней — снова первая
      if ((delta === -1 && index === 0 && n === 1) || nextIndex === index) {
        setNonce((x) => x + 1);
        return;
      }
      if (delta === -1 && index === 0) {
        setNonce(0);
        setIndex(nextIndex); // «назад» с первой — на последнюю (цикл в обе стороны)
        return;
      }
      haptic.selection();
      if (!preview) writeActive(items[nextIndex].key);
      setNonce(0);
      setIndex(nextIndex);
    },
    [n, index, items, preview, setProgress],
  );
  const next = useCallback(() => go(1), [go]);

  // ---------- Жесты ----------
  // Свайп — интерактивный: соседние экраны едут за пальцем (CSS-переменная --dx на сцене, без перерисовки React), после отпускания
  // переход завершается плавно, а при отмене экран возвращается на место. Касание, удержание и автопереход работают как раньше.
  const g = useRef({ x: 0, y: 0, t: 0, timer: 0 as number | undefined, moved: false, held: false, id: -1, drag: false, dx: 0, lastX: 0, lastT: 0, v: 0 });
  const animating = useRef(false);
  const setDx = (px: number) => stageRef.current?.style.setProperty("--dx", `${px}px`);
  const setAnimClass = (on: boolean) => stageRef.current?.classList.toggle(styles.animating, on);
  // После смены экрана (index/nonce) — сбрасываем смещение ДО отрисовки: новые позиции слайдов уже учитывают переход, скачка нет
  useLayoutEffect(() => {
    setAnimClass(false);
    setDx(0);
    animating.current = false;
    setSide(1);
  }, [index, nonce]);

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as Element).closest("[data-ctl]")) return; // кнопки не должны листать истории
    if (animating.current) return;
    g.current = { x: e.clientX, y: e.clientY, t: Date.now(), timer: undefined, moved: false, held: false, id: e.pointerId, drag: false, dx: 0, lastX: e.clientX, lastT: Date.now(), v: 0 };
    g.current.timer = window.setTimeout(() => {
      if (!g.current.moved) {
        g.current.held = true;
        setHeld(true);
      }
    }, HOLD_MS);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (e.pointerId !== g.current.id) return;
    const dx = e.clientX - g.current.x;
    const dy = e.clientY - g.current.y;
    if (Math.hypot(dx, dy) > TAP_SLOP_PX) {
      g.current.moved = true;
      window.clearTimeout(g.current.timer);
      if (g.current.held) {
        g.current.held = false; // сначала подержали, потом повели в сторону: это свайп, а не пауза
        setHeld(false);
      }
      // Намерение определяем один раз: горизонтальное движение — тянем экраны, вертикальное — игнорируем (прокрутки здесь нет)
      if (!g.current.drag && n > 1 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        g.current.drag = true;
        if (n === 2) setSide(dx < 0 ? 1 : -1);
        try {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } catch {
          /* синтетические события в тестах */
        }
      }
    }
    if (g.current.drag) {
      const now = Date.now();
      const dt = Math.max(1, now - g.current.lastT);
      g.current.v = (e.clientX - g.current.lastX) / dt;
      g.current.lastX = e.clientX;
      g.current.lastT = now;
      g.current.dx = dx;
      setDx(dx);
    }
  };
  const finishDrag = (dir: 1 | -1 | 0) => {
    const stage = stageRef.current;
    if (!stage) return;
    const w = stage.getBoundingClientRect().width;
    animating.current = true;
    if (reducedMotion()) {
      // без анимации: сразу итоговое состояние
      if (dir === 0) {
        setDx(0);
        animating.current = false;
      } else go(dir);
      return;
    }
    setAnimClass(true);
    setDx(dir === 0 ? 0 : dir === 1 ? -w : w);
    window.setTimeout(() => {
      if (dir === 0) {
        setAnimClass(false);
        animating.current = false;
      } else go(dir); // layout-эффект выше сбросит смещение и класс до отрисовки
    }, SLIDE_MS + 20);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (e.pointerId !== g.current.id) return;
    g.current.id = -1;
    window.clearTimeout(g.current.timer);
    if (g.current.drag) {
      g.current.drag = false;
      const w = (e.currentTarget as HTMLElement).getBoundingClientRect().width || 1;
      const dx = g.current.dx;
      const fast = Math.abs(g.current.v) > COMMIT_VELOCITY && Math.abs(dx) > 12;
      const far = Math.abs(dx) > w * COMMIT_RATIO;
      if ((far || fast) && Math.sign(dx || g.current.v) === Math.sign(g.current.v || dx)) finishDrag(dx < 0 ? 1 : -1);
      else finishDrag(0); // жест отменён — экран возвращается на место
      return;
    }
    if (g.current.held) {
      setHeld(false);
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
    if (g.current.drag) {
      g.current.drag = false;
      finishDrag(0);
    }
  };

  // ---------- Покупка: тот же внутренний путь, что и на странице спектакля ----------
  const goSeats = (show: Show, perf: Performance) => {
    setSheet(null);
    navigate(isExternalSale(perf) ? `/show/${show.id}` : `/booking/${show.id}?perf=${perf.id}`);
  };
  const onBuy = async () => {
    const show = current?.show;
    if (!show || buying) return;
    setNotice("");
    if (preview) {
      setNotice("В предпросмотре покупка не открывается.");
      return;
    }
    if (!config.purchasingEnabled) {
      navigate(`/show/${show.id}`);
      return;
    }
    setBuying(true);
    try {
      const full = await api.getShow(show.id);
      const sessions = upcoming(full.performances).filter(isBuyable).filter((p) => isExternalSale(p) || config.purchasingEnabled);
      const chosen = current.performanceId ? sessions.find((p) => p.id === current.performanceId) : undefined;
      if (sessions.length === 0) setNotice("Билетов на ближайшие сеансы нет.");
      else if (chosen) {
        if (isExternalSale(chosen)) navigate(`/show/${show.id}`);
        else goSeats(show, chosen);
      } else if (sessions.length === 1) {
        if (isExternalSale(sessions[0])) navigate(`/show/${show.id}`);
        else goSeats(show, sessions[0]);
      } else setSheet({ show, sessions });
    } catch {
      setNotice("Не удалось загрузить сеансы. Попробуйте ещё раз.");
    } finally {
      setBuying(false);
    }
  };

  const readyOnce = useRef(false);
  const handleReady = useCallback(() => {
    if (readyOnce.current) return;
    readyOnce.current = true;
    onReady?.();
  }, [onReady]);

  if (!current) return null;
  const show = current.show;
  const paused = held || hidden || !!sheet;

  // Экран «истории» = медиа + затемнение + текст/кнопка/индикатор: едет целиком (в том числе текстовые экраны).
  // Текущий экран стоит первым в разметке и один несёт data-testid; соседние — декоративные копии (aria-hidden, без кнопок).
  const slideList: { it: StoryItem; offset: number }[] = [{ it: current, offset: 0 }];
  if (n > 2) {
    if (nextItem) slideList.push({ it: nextItem, offset: 1 });
    if (prevItem) slideList.push({ it: prevItem, offset: -1 });
  } else if (n === 2 && nextItem) slideList.push({ it: nextItem, offset: side });

  const renderSlide = (it: StoryItem, offset: number) => {
    const isCurrent = offset === 0;
    const sShow = it.show;
    const sHasTickets = sShow?.price_from != null;
    const sWhen = sShow?.next_date ? `${formatDayMonth(sShow.next_date)} · ${formatWeekday(sShow.next_date)}, ${formatTime(sShow.next_date)}` : "";
    const sMeta = sShow ? [sWhen, sHasTickets ? `от ${formatPrice(sShow.price_from!)}` : ""].filter(Boolean).join(" · ") || `${sShow.age_rating}+` : "";
    const tid = (id: string) => (isCurrent ? { "data-testid": id } : {});
    return (
      <div
        key={isCurrent ? `${it.key}-${nonce}` : `${it.key}-0`}
        className={styles.slide}
        style={{ transform: `translate3d(calc(${offset * 100}% + var(--dx, 0px)), 0, 0)` }}
        aria-hidden={isCurrent ? undefined : true}
        data-slide={isCurrent ? "current" : offset > 0 ? "next" : "prev"}
      >
        <StoryMedia
          media={it.media}
          title={it.title}
          active={isCurrent}
          paused={paused || !isCurrent}
          durationMs={it.durationMs || config.storyImageMs}
          onProgress={isCurrent ? setProgress : () => {}}
          onEnded={isCurrent ? next : () => {}}
          onReady={isCurrent ? handleReady : undefined}
          onBuffering={isCurrent ? setBuffering : undefined}
        />
        <div className={styles.shade} aria-hidden="true" />
        <div className={styles.info}>
          {sShow && <Badges items={showBadges(sShow)} onMedia />}
          {it.title && (
            <FitTitle as="h1" className={styles.title} max={22}>
              {it.title}
            </FitTitle>
          )}
          {it.description && (
            <p className={styles.meta} {...tid("story-desc")}>
              {it.description}
            </p>
          )}
          {sMeta && (
            <p className={styles.meta} {...tid("story-meta")}>
              {sMeta}
            </p>
          )}
          {isCurrent && notice && (
            <p className={styles.notice} role="alert" data-ctl>
              {notice}
            </p>
          )}
          {sShow && (
            <div data-ctl={isCurrent ? "" : undefined}>
              {isCurrent ? (
                <Button block disabled={!sHasTickets} loading={buying} onClick={onBuy} data-testid="story-buy">
                  {sHasTickets ? "Выбрать места" : "Скоро в продаже"}
                </Button>
              ) : (
                <Button block disabled tabIndex={-1}>
                  {sHasTickets ? "Выбрать места" : "Скоро в продаже"}
                </Button>
              )}
            </div>
          )}
          {/* Тонкий индикатор прямо под кнопкой, с постоянным зазором; под ним остаётся свободное место (не прижат к краю экрана) */}
          <div className={styles.progress} aria-hidden="true" {...tid("story-progress")}>
            <div ref={isCurrent ? barRef : undefined} className={styles.bar} {...tid("story-bar")} />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      ref={stageRef}
      className={`${styles.stage} ${preview ? styles.preview : ""}`}
      data-testid="stories"
      data-show-id={show?.id ?? ""}
      data-story={current.key}
      data-kind={current.kind}
      data-index={index}
      data-count={n}
      data-paused={paused ? "1" : "0"}
      data-buffering={buffering ? "1" : "0"}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      {slideList.map(({ it, offset }) => renderSlide(it, offset))}

      <div className={styles.top} data-ctl>
        {!preview && role === "admin" ? (
          <button type="button" onClick={() => navigate("/admin")} data-testid="admin-entry" className={styles.adminBtn}>
            Админ. кабинет
          </button>
        ) : (
          <span />
        )}
        {preview ? (
          <Button size="sm" onClick={onClose} data-testid="preview-close" className={styles.gallery}>
            Закрыть
          </Button>
        ) : (
          <Button size="sm" onClick={() => navigate("/catalogue")} data-testid="gallery" className={styles.gallery}>
            Афиша
          </Button>
        )}
      </div>

      {sheet && (
        <div data-ctl onPointerDown={(e) => e.stopPropagation()}>
          <SessionSheet title={sheet.show.title} sessions={sheet.sessions} onPick={(p) => goSeats(sheet.show, p)} onClose={() => setSheet(null)} />
        </div>
      )}
    </div>
  );
}
