// Общие состояния экрана: скелетон, ошибка, пусто.
import type { CSSProperties, ReactNode } from "react";
import Button from "./Button";
import Icon, { type IconName } from "./Icon";
import styles from "./ui.module.css";

interface SkeletonProps {
  width?: CSSProperties["width"];
  height?: CSSProperties["height"];
  style?: CSSProperties;
}

/** Серый блок-заглушка с бегущим бликом, пока грузятся данные */
export function Skeleton({ width = "100%", height = 16, style }: SkeletonProps) {
  return <span className={styles.skeleton} style={{ width, height, ...style }} aria-hidden="true" />;
}

interface MessageProps {
  icon?: IconName;
  title: string;
  text?: ReactNode;
  action?: ReactNode;
}

function Message({ icon = "masks", title, text, action }: MessageProps) {
  return (
    <div className={styles.message} role="status">
      <Icon name={icon} size={36} className={styles.messageIcon} />
      <p className={styles.messageTitle}>{title}</p>
      {text && <p className={styles.messageText}>{text}</p>}
      {action && <div className={styles.messageAction}>{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  return (
    <Message
      icon="alert"
      title="Что-то пошло не так"
      text={error.message}
      action={
        onRetry && (
          <Button variant="secondary" onClick={onRetry}>
            Повторить
          </Button>
        )
      }
    />
  );
}

export function EmptyState(props: MessageProps) {
  return <Message {...props} />;
}
