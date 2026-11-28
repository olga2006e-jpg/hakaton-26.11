import { useState } from "react";
import Poster from "../../components/Poster/Poster";
import styles from "./admin.module.css";

/** Предпросмотр в форме: показывает афишу с теми же пропорциями и обрезкой, что в афише (4:3) */
export default function PosterPreview({ src, title }: { src: string; title: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <>
      <Poster src={src} title={title || "Новый спектакль"} className={styles.preview} onStatus={(s) => setFailed(s === "error")} />
      {failed && (
        <p className={`${styles.banner} ${styles.error}`} role="status">
          Не удалось загрузить картинку по этой ссылке. Проверьте адрес.
        </p>
      )}
    </>
  );
}
