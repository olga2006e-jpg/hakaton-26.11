import { useEffect, useRef, useState } from "react";
import { resolvePosterUrl } from "../../utils/posters";
import styles from "./StoryMedia.module.css";

/** Медиа истории. Сейчас используются афиши/фото (image); video — готовая ветка на будущее (без звука и без элементов управления звуком) */
export type StoryMediaSource =
  | { kind: "image"; src: string }
  | { kind: "video"; src: string; poster?: string };

interface Props {
  media: StoryMediaSource | null;
  title: string;
  /** Это активная история: только она играет и считает время */
  active: boolean;
  /** Пауза (удержание пальцем, приложение скрыто, открыт лист выбора сеанса) */
  paused: boolean;
  /** Длительность истории-картинки, мс */
  durationMs: number;
  /** Реальный прогресс 0…1 (для картинки — от таймера, для видео — от currentTime/duration) */
  onProgress: (p: number) => void;
  /** История закончилась (таймер картинки истёк либо сработало ended у видео) */
  onEnded: () => void;
}

/** Видео допускаем только по https или с нашего сервера; всё остальное — запасной вариант (афиша) */
export function safeVideoUrl(raw: string | null | undefined): string {
  const u = (raw ?? "").trim();
  if (/^https:\/\/[^\s]+$/i.test(u) || /^\/(?!\/)[^\s]+$/.test(u)) return u;
  return "";
}

export default function StoryMedia({ media, title, active, paused, durationMs, onProgress, onEnded }: Props) {
  const [videoFailed, setVideoFailed] = useState(false);
  const useVideo = media?.kind === "video" && !videoFailed && !!safeVideoUrl(media.src);
  const imageSrc = resolvePosterUrl(media?.kind === "image" ? media.src : media?.kind === "video" ? media.poster : "");
  const [imgState, setImgState] = useState<"loading" | "loaded" | "error">(imageSrc ? "loading" : "error");

  // Таймер картинки: считаем реально прошедшее время показа (без пауз), а не «анимацию на 7 секунд»
  const elapsed = useRef(0);
  const last = useRef<number | null>(null);
  const raf = useRef(0);
  const endedRef = useRef(false);
  const cbs = useRef({ onProgress, onEnded });
  cbs.current = { onProgress, onEnded };

  // Картинка начинает отсчёт только когда загружена (или точно не загрузится) — иначе зритель увидит пустой экран
  const timerReady = !useVideo && (imgState === "loaded" || imgState === "error");

  useEffect(() => {
    if (!active || !timerReady || paused) {
      last.current = null;
      return;
    }
    const tick = (t: number) => {
      if (last.current != null) elapsed.current += t - last.current;
      last.current = t;
      const p = Math.min(1, elapsed.current / durationMs);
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
  }, [active, timerReady, paused, durationMs]);

  // Видео: играет только активное; прогресс — по времени воспроизведения; конец — событие ended
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (active && !paused) void v.play().catch(() => setVideoFailed(true));
    else v.pause();
  }, [active, paused, useVideo]);

  const videoSrc = media?.kind === "video" ? safeVideoUrl(media.src) : "";

  return (
    <div className={styles.media} data-testid="story-media" data-kind={useVideo ? "video" : "image"} data-state={imgState}>
      {imageSrc && imgState !== "error" && (
        <img
          className={styles.img}
          src={imageSrc}
          draggable={false}
          alt={`Афиша спектакля «${title}»`}
          decoding="async"
          onLoad={() => setImgState("loaded")}
          onError={() => setImgState("error")}
        />
      )}
      {useVideo && active && (
        <video
          ref={videoRef}
          className={styles.video}
          src={videoSrc}
          poster={imageSrc || undefined}
          muted
          playsInline
          preload="auto"
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            if (v.duration > 0) cbs.current.onProgress(Math.min(1, v.currentTime / v.duration));
          }}
          onEnded={() => {
            if (!endedRef.current) {
              endedRef.current = true;
              cbs.current.onEnded();
            }
          }}
          onError={() => setVideoFailed(true)}
        />
      )}
      {!useVideo && (!imageSrc || imgState === "error") && (
        <div className={styles.fallback} role="img" aria-label={`Афиши спектакля «${title}» нет`}>
          <span aria-hidden="true">{title.trim().charAt(0).toUpperCase() || "?"}</span>
        </div>
      )}
    </div>
  );
}
