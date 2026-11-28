import styles from "./admin.module.css";

export type SaveState = "clean" | "dirty" | "saving" | "saved" | "error";

const TEXT: Record<SaveState, string> = {
  clean: "",
  dirty: "Есть несохранённые изменения",
  saving: "Сохраняем…",
  saved: "Изменения сохранены",
  error: "Не удалось сохранить",
};

/** Статус сохранения рядом с кнопкой «Сохранить»: сотрудник видит результат там, где нажал, а не только вверху длинной страницы. */
export default function SaveStatus({ state, detail }: { state: SaveState; detail?: string }) {
  if (state === "clean") return null;
  return (
    <p className={`${styles.saveStatus} ${styles["save_" + state]}`} role={state === "error" ? "alert" : "status"} data-testid="save-status" data-state={state}>
      <span aria-hidden="true">{state === "saved" ? "✓ " : state === "dirty" ? "● " : state === "error" ? "! " : ""}</span>
      {TEXT[state]}
      {state === "error" && detail ? `: ${detail}` : ""}
    </p>
  );
}
