import type { PublicationEntity } from "../../api/types";
import { resolvePosterUrl } from "../../utils/posters";
import { toHtml } from "../../utils/richText";
import styles from "./PostPreview.module.css";

const isVideo = (u: string) => /\.(mp4|webm)$/i.test(u);

interface Props {
  text: string;
  entities: PublicationEntity[];
  buttonText: string;
  media?: string;
}

/** Предпросмотр поста как в Telegram. Показывает ровно те text/entities/подпись кнопки, что уйдут в Bot API (toHtml экранирует всё и проверяет адреса). */
export default function PostPreview({ text, entities, buttonText, media }: Props) {
  return (
    <div className={styles.post} data-testid="pub-preview">
      <div className={styles.bubble}>
        {media && (isVideo(media) ? <video src={media} controls muted playsInline preload="metadata" /> : <img src={resolvePosterUrl(media)} alt="" />)}
        {text ? <div className={styles.text} data-testid="pub-preview-text" dangerouslySetInnerHTML={{ __html: toHtml(text, entities) }} /> : <div className={`${styles.text} ${styles.empty}`} data-testid="pub-preview-text">Здесь появится текст публикации</div>}
      </div>
      <div className={styles.button} data-testid="pub-button" role="presentation">{buttonText}</div>
    </div>
  );
}
