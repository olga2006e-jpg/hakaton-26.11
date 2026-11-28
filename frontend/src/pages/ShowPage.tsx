import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ApiError, api } from "../api/client";
import ShowDetails, { ShowDetailsSkeleton } from "../components/ShowDetails/ShowDetails";
import Button from "../components/ui/Button";
import { EmptyState, ErrorState } from "../components/ui/States";
import { useAsync } from "../hooks/useAsync";
import { haptic, isInTelegram, mainButton } from "../telegram/webapp";
import { formatDateTime, formatPrice } from "../utils/format";
import { isBuyable, upcoming } from "../utils/shows";
import { config } from "../config";
import styles from "./pages.module.css";

export default function ShowPage() {
  const { id } = useParams(); // id из адреса /show/:id — это строка
  const showId = Number(id);
  const navigate = useNavigate();
  const { data: show, loading, error, reload } = useAsync(() => api.getShow(showId), [showId]);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  // Когда данные пришли — заранее выбираем ближайший доступный сеанс
  useEffect(() => {
    if (show) setSelectedId(upcoming(show.performances).find(isBuyable)?.id ?? null);
  }, [show]);

  const selectedPerf = show?.performances.find((p) => p.id === selectedId);
  const canOpen = !!selectedPerf && config.purchasingEnabled;
  const goSeats = () => {
    // Защита: пока покупка не включена, переход к местам невозможен ни кнопкой, ни обработчиком MainButton
    if (!config.purchasingEnabled || !selectedPerf || !show) return;
    navigate(`/booking/${show.id}?perf=${selectedPerf.id}`);
  };
  const goRef = useRef(goSeats);
  goRef.current = goSeats;

  // Нативная MainButton Telegram: «Выбрать места». В обычном браузере вместо неё — HTML-кнопка внизу.
  const nativeMain = isInTelegram() && mainButton.available();
  const mainVisible = nativeMain && !!selectedPerf;
  useEffect(() => {
    if (!mainVisible) return;
    const onMain = () => {
      haptic.impact("light");
      goRef.current();
    };
    mainButton.show(onMain);
    return () => mainButton.hide(onMain);
  }, [mainVisible]);
  useEffect(() => {
    if (mainVisible) {
      mainButton.set({ text: config.purchasingEnabled ? "Выбрать места" : "Продажа скоро откроется", active: config.purchasingEnabled, progress: false });
    }
  }, [mainVisible]);

  if (loading) {
    return (
      <div className="page">
        <ShowDetailsSkeleton />
      </div>
    );
  }

  if (error) {
    // 404 — нет такого id, 422 — в адресе вообще не число (/show/abc)
    const notFound = error instanceof ApiError && (error.status === 404 || error.status === 422);
    return (
      <div className="page">
        {notFound ? (
          <EmptyState
            title="Спектакль не найден"
            text="Возможно, он уже снят с репертуара."
            action={<Button onClick={() => navigate("/", { replace: true })}>Открыть афишу</Button>}
          />
        ) : (
          <ErrorState error={error} onRetry={reload} />
        )}
      </div>
    );
  }

  if (!show) return null;
  const selected = show.performances.find((p) => p.id === selectedId);

  return (
    <div className={`page ${styles.showPage}`}>
      <ShowDetails
        show={show}
        selectedId={selectedId}
        onSelect={(p) => setSelectedId(p.id)}
        afterSessions={
          selected ? (
            <p className={styles.selectedLine}>
              <strong>{formatDateTime(selected.starts_at)}</strong>
              {selected.min_price != null && <span className="muted">от {formatPrice(selected.min_price)}</span>}
            </p>
          ) : upcoming(show.performances).length > 0 ? (
            <p className="muted small" style={{ marginTop: 8 }}>
              Билетов на эти сеансы нет.
            </p>
          ) : null
        }
      />

      {!nativeMain && (
        <div className="sticky-cta" style={{ marginTop: 12 }}>
          <Button block disabled={!canOpen} onClick={goSeats}>
            {!selected ? "Нет билетов в продаже" : config.purchasingEnabled ? "Выбрать места" : "Продажа скоро откроется"}
          </Button>
        </div>
      )}
    </div>
  );
}
