import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ApiError, api } from "../api/client";
import ShowDetails, { ShowDetailsSkeleton } from "../components/ShowDetails/ShowDetails";
import Button from "../components/ui/Button";
import { EmptyState, ErrorState } from "../components/ui/States";
import { useAsync } from "../hooks/useAsync";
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
    <div className="page">
      <ShowDetails show={show} selectedId={selectedId} onSelect={(p) => setSelectedId(p.id)} />

      <div className="sticky-cta" style={{ marginTop: 16 }}>
        {selected && (
          <div className={styles.selectedInfo}>
            <strong>{formatDateTime(selected.starts_at)}</strong>
            {selected.min_price != null && <span className="muted">от {formatPrice(selected.min_price)}</span>}
          </div>
        )}
        <Button
          block
          disabled={!selected || !config.purchasingEnabled}
          onClick={() => navigate(`/booking/${show.id}?perf=${selected!.id}`)}
        >
          {!selected ? "Нет билетов в продаже" : config.purchasingEnabled ? "Выбрать места" : "Продажа скоро откроется"}
        </Button>
      </div>
    </div>
  );
}
