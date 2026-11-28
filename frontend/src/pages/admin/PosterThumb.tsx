import Poster from "../../components/Poster/Poster";
import styles from "./admin.module.css";

/** Миниатюра афиши в списке кабинета: те же загрузка, обрезка и запасная плитка, что и в афише */
export default function PosterThumb({ src, title }: { src: string; title: string }) {
  return <Poster src={src} title={title} ratio="3 / 4" className={styles.thumb} />;
}
