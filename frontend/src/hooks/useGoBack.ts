import { useCallback } from "react";
import { useNavigate } from "react-router-dom";

/**
 * «Назад» с запасным маршрутом. Если зритель пришёл по deep link
 * сразу на спектакль, истории нет — тогда ведём на fallback (Афишу).
 * react-router хранит номер шага истории в window.history.state.idx.
 */
export function useGoBack(fallback = "/") {
  const navigate = useNavigate();
  return useCallback(() => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate(fallback, { replace: true });
  }, [navigate, fallback]);
}
