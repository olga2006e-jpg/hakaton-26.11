import { useEffect, useRef, useState } from "react";
import { config } from "../../config";
import { resolvePosterUrl } from "../../utils/posters";
import styles from "./StoryMedia.module.css";

/** Медиа истории: фото/афиша (image) или ролик (video). Ролик показывается сразу, без «афиши-заглушки» перед ним. */
export type StoryMediaSource = { kind: "image"; src: string } | { kind: "video"; src: string };

interface Props {
  media: StoryMediaSource | null;
  title: string;
  /** Это активная история: только она играет и считает время. Неактивная (следующая) лишь подгружается, невидима и стоит на паузе */
  active: boolean;
  /** Пауза (удержание пальцем, приложение скрыто, открыт лист выбора сеанса) */
  paused: boolean;
  /** Длительность показа фото/афиши, мс */
  durationMs: number;
  /** Реальный прогресс 0…1: у фото — от таймера, у видео — от фактического времени воспроизведения */
  onProgress: (p: number) => void;
  /** История закончилась (таймер фото или конец ролика) */
  onEnded: () => void;
  /** Медиа готово к показу (картинка загружена / у ролика есть первый кадр) либо точно не загрузится */
  onReady?: () => void;
  /** Ролик буферизуется: показ приостановлен, пока данные не догрузятся */
  onBuffering?: (buffering: boolean) => void;
}

/** Видео допускаем только по https или с нашего сервера; всё остальное — запасной вариант */
export function safeVideoUrl(raw: string | null | undefined): string {
  const u = (raw ?? "").trim();
  if (/^https:\/\/[^\s]+$/i.test(u) || /^\/(?!\/)[^\s]+$/.test(u)) return u;
  return "";
}

const READY_TIMEOUT_MS = 10_000; // ролик, который за это время так и не дал первый кадр, считаем недоступным
const FALLBACK_MS = 5_000; // сколько показывать «запасной» кадр, если медиа не загрузилось

export default function StoryMedia({ media, title, active, paused, durationMs, onProgress, onEnded, onReady, onBuffering }: Props) {
  const isVideo = media?.kind === "video" && !!safeVideoUrl(media.src);
  const imageSrc = !isVideo && media?.kind === "image" ? resolvePosterUrl(media.src) : "";
  const [state, setState] = useState<"loading" | "ready" | "failed">(imageSrc || isVideo ? "loading" : "failed");
  const [shown, setShown] = useState(false); // у ролика — пошёл первый кадр; пока нет, закрываем пустой фон фирменной заставкой
  const [blocked, setBlocked] = useState(false); // iOS не дал автозапуск: показываем первый кадр и ведём время таймером
  const cbs = useRef({ onProgress, onEnded, onReady, onBuffering });
  cbs.current = { onProgress, onEnded, onReady, onBuffering };
  const endedRef = useRef(false);
  const readyNotified = useRef(false);

  // «Готово» сообщаем только когда история активна (скрытая подгрузка зрителю ничего не обещает)
  useEffect(() => {
    if (active && state !== "loading" && !readyNotified.current) {
      readyNotified.current = true;
      cbs.current.onReady?.();
    }
  }, [active, state]);

  // Таймер фото/афиши, а также запасной таймер (ролик недоступен или автозапуск заблокирован): считаем реально прошедшее время без пауз
  const elapsed = useRef(0);
  const last = useRef<number | null>(null);
  const raf = useRef(0);
  const timerMode = !isVideo || state === "failed" || blocked;
  const total = isVideo && state === "failed" ? FALLBACK_MS : durationMs;
  const timerReady = timerMode && state !== "loading";
  useEffect(() => {
    if (!active || !timerReady || paused) {
      last.current = null;
      return;
    }
    const tick = (t: number) => {
      if (last.current != null) elapsed.current += t - last.current;
      last.current = t;
      const p = Math.min(1, elapsed.current / total);
      cbs.current.onProgress(p);
      if (p >= 1) {
        if (!endedRef.current) {
          endedRef.current = true;
          cbs.current.onEnded();
        }
        return;
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf.current);
      last.current = null;
    };
  }, [active, timerReady, paused, total]);

  // ---------- Видео ----------
  const videoRef = useRef<HTMLVideoElement>(null);
  const src = isVideo ? safeVideoUrl(media!.src) : "";

  // Неготовый за разумное время ролик — недоступный (дальше сработает запасной таймер, очередь не застрянет)
  useEffect(() => {
    if (!isVideo || state !== "loading" || !active) return;
    const t = window.setTimeout(() => setState((s) => (s === "loading" ? "failed" : s)), READY_TIMEOUT_MS);
    return () => window.clearTimeout(t);
  }, [isVideo, state, active]);

  // Играет только активный и не на паузе; прогресс читаем из реального времени воспроизведения (гладко, через rAF)
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !isVideo) return;
    if (!active || paused || state === "failed") {
      v.pause();
      return;
    }
    let tries = 0;
    const play = () =>
      v.play().catch(() => {
        if (++tries < 2) window.setTimeout(play, 300);
        else setBlocked(true);
      });
    void play();
  }, [active, paused, isVideo, state]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !isVideo || !active || paused || timerMode) return;
    let id = 0;
    const loop = () => {
      if (v.duration > 0 && !v.paused) cbs.current.onProgress(Math.min(1, v.currentTime / v.duration));
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, [active, paused, isVideo, timerMode, state]);

  // Освобождаем плеер: остановить, сбросить источник и буфер (на iPhone иначе живые видео копятся в памяти).
  // Если эффект сработал повторно (StrictMode в разработке), источник возвращаем на место.
  useEffect(() => {
    const v = videoRef.current;
    if (v && src && !v.getAttribute("src")) {
      v.src = src;
      v.load();
    }
    return () => {
      if (!v) return;
      try {
        v.pause();
        v.removeAttribute("src");
        v.load();
      } catch {
        /* элемент уже убран */
      }
    };
  }, [src]);
  // Ролик перестал быть активным (но остался подгруженным) — на паузу и в начало
  useEffect(() => {
    const v = videoRef.current;
    if (v && !active) v.pause();
  }, [active]);

  const setBuffering = (b: boolean) => {
    if (active) cbs.current.onBuffering?.(b);
  };

  return (
    <div className={styles.media} data-testid={active ? "story-media" : "story-media-next"} data-kind={isVideo ? "video" : "image"} data-state={state} data-active={active ? "1" : "0"} style={active ? undefined : { visibility: "hidden" }}>
      {imageSrc && state !== "failed" && (
        <img
          className={styles.img}
          src={imageSrc}
          draggable={false}
          alt={title}
          decoding="async"
          // Подгрузка следующей картинки идёт в фоне; активная — приоритетная
          fetchPriority={active ? "high" : "low"}
          onLoad={() => {
            setState("ready");
            setShown(true);
          }}
          onError={() => setState("failed")}
        />
      )}
      {isVideo && state !== "failed" && (
        <video
          ref={videoRef}
          className={styles.video}
          src={src}
          muted
          playsInline
          disablePictureInPicture
          preload="auto"
          onLoadedData={() => setState((s) => (s === "loading" ? "ready" : s))}
          onCanPlay={() => setBuffering(false)}
          onPlaying={() => {
            setBuffering(false);
            setShown(true);
          }}
          onWaiting={() => setBuffering(true)}
          onStalled={() => setBuffering(true)}
          onEnded={() => {
            if (!endedRef.current) {
              endedRef.current = true;
              cbs.current.onEnded();
            }
          }}
          onError={() => setState("failed")}
        />
      )}
      {/* Пока медиа не готово (или не загрузилось) — не пустой чёрный кадр, а фирменный фон со знаком театра */}
      {(state === "failed" || (!shown && !blocked)) && (
        <div className={`${styles.placeholder} ${state === "failed" ? "" : styles.loadingPulse}`} data-testid="story-placeholder" role={state === "failed" ? "img" : undefined} aria-label={state === "failed" ? "Медиа недоступно" : undefined} aria-hidden={state === "failed" ? undefined : true}>
          <img src={config.brandLogoDark} width={2048} height={416} alt="" draggable={false} />
        </div>
      )}
    </div>
  );
}
