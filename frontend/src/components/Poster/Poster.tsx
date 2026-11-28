import { useEffect, useRef, useState } from "react";
import { resolvePosterUrl } from "../../utils/posters";
import styles from "./Poster.module.css";

interface Props {
  src: string; // poster_url как он лежит в данных
  title: string;
  /** Пропорции рамки. Картинка заполняет её через object-fit: cover — любые фото обрезаются одинаково. */
  ratio?: string;
  /** Постер в первом экране: грузим сразу, без lazy */
  priority?: boolean;
  className?: string;
  /** Заполнить всю высоту родителя (object-fit: cover), без собственных пропорций — для карточки афиши */
  fill?: boolean;
  /** Родные пропорции файла: ширина по колонке, высота по реальному размеру картинки; без обрезки и растяжения */
  natural?: boolean;
  /** Сообщает снаружи, как идёт загрузка (кабинет показывает подсказку при ошибке) */
  onStatus?: (status: "loading" | "loaded" | "error") => void;
}

/**
 * Единый постер для афиши, страницы спектакля и кабинета: рамка с фиксированными пропорциями,
 * бегущий блик, пока картинка грузится, и запасная плитка, если адреса нет или файл не открылся.
 * Меняйте афишу только через poster_url — код трогать не нужно (см. utils/posters.ts).
 */
export default function Poster(props: Props) {
  return <PosterImage key={resolvePosterUrl(props.src)} {...props} />;
}

function PosterImage({ src, title, ratio = "4 / 3", priority = false, className = "", fill = false, natural = false, onStatus }: Props) {
  const url = resolvePosterUrl(src);
  const [status, setStatus] = useState<"loading" | "loaded" | "error">(url ? "loading" : "error");
  const imgRef = useRef<HTMLImageElement>(null);

  // Новый адрес → начинаем загрузку заново
  useEffect(() => {
    setStatus(url ? "loading" : "error");
  }, [url]);

  useEffect(() => {
    onStatus?.(status);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  // Картинка могла загрузиться из кэша до того, как React повесил onLoad
  useEffect(() => {
    const img = imgRef.current;
    if (img?.complete) setStatus(img.naturalWidth > 0 ? "loaded" : "error");
  }, [url]);

  return (
    <div
      className={`${styles.frame} ${fill ? styles.fill : ""} ${natural ? styles.natural : ""} ${className}`}
      style={fill || (natural && status === "loaded") ? undefined : { aspectRatio: natural ? "3 / 4" : ratio }}
    >
      {status === "loading" && <span className={styles.shimmer} aria-hidden="true" />}
      {url && status !== "error" && (
        <img
          ref={imgRef}
          className={`${styles.img} ${natural ? styles.imgNatural : ""} ${status === "loaded" ? styles.visible : ""}`}
          src={url}
          alt={`Афиша спектакля «${title}»`}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          onLoad={() => setStatus("loaded")}
          onError={() => setStatus("error")}
        />
      )}
      {status === "error" && (
        <div className={styles.fallback} role="img" aria-label={`Афиши спектакля «${title}» нет`}>
          <span aria-hidden="true">{title.trim().charAt(0).toUpperCase() || "?"}</span>
        </div>
      )}
    </div>
  );
}
