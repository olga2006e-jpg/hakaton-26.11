import { useEffect } from "react";
import { confirmAction } from "../telegram/webapp";

export const UNSAVED_QUESTION = "Есть несохранённые изменения. Выйти без сохранения?";

/** Пока в форме есть несохранённые изменения — браузер/WebView спросит перед закрытием страницы. Для переходов внутри приложения: confirmLeave(). */
export function useUnsavedGuard(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);
}

export const confirmLeave = (dirty: boolean): Promise<boolean> => (dirty ? confirmAction(UNSAVED_QUESTION) : Promise.resolve(true));
