import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ApiError, api } from "../api/client";
import type { Performance } from "../api/types";
import SessionSheet from "../components/SessionSheet/SessionSheet";
import ShowDetails, { ShowDetailsSkeleton } from "../components/ShowDetails/ShowDetails";
import Button from "../components/ui/Button";
import { EmptyState, ErrorState } from "../components/ui/States";
import { useAsync } from "../hooks/useAsync";
import { haptic } from "../telegram/webapp";
import { isBuyable, upcoming } from "../utils/shows";
import { isExternalSale, openOperator } from "../utils/sales";
import { config } from "../config";
import styles from "./pages.module.css";

export default function ShowPage() {
  const { id } = useParams(); // id из адреса /show/:id — это строка
  const showId = Number(id);
  const navigate = useNavigate();
  const { data: show, loading, error, reload } = useAsync(() => api.getShow(showId), [showId]);
  const [sheet, setSheet] = useState(false);

  // Сеансы, которые можно купить: нативно (если покупка включена) или у оператора (если так настроено для сеанса)
  const buyable = useMemo(
    () => upcoming(show?.performances).filter(isBuyable).filter((p) => isExternalSale(p) || config.purchasingEnabled),
    [show],
  );
  const allExternal = buyable.length > 0 && buyable.every(isExternalSale);

  // Сеанс всегда передаётся явно (?perf=ID) — экран мест никогда не подставляет «подходящий» сеанс сам.
  // Сеанс у оператора открывает ссылку ЭТОГО сеанса — только по нажатию на явную кнопку/пункт «у оператора».
  const goSeats = (perf: Performance) => {
    if (!show) return;
    setSheet(false);
    if (isExternalSale(perf)) {
      openOperator(perf);
      return;
    }
    if (!config.purchasingEnabled) return; // пока покупка не включена, перейти к местам нельзя ни кнопкой, ни листом
    navigate(`/booking/${show.id}?perf=${perf.id}`);
  };
  // Один сеанс → сразу к залу (или к оператору); несколько → компактный выбор даты и времени
  const onCta = () => {
    if (buyable.length === 0) return;
    if (buyable.length === 1) goSeats(buyable[0]);
    else setSheet(true);
  };

  // Лист выбора закрываем при уходе со страницы / смене спектакля
  const lastShow = useRef(showId);
  useEffect(() => {
    if (lastShow.current !== showId) {
      lastShow.current = showId;
      setSheet(false);
    }
  }, [showId]);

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
            action={<Button onClick={() => navigate("/catalogue", { replace: true })}>Открыть афишу</Button>}
          />
        ) : (
          <ErrorState error={error} onRetry={reload} />
        )}
      </div>
    );
  }

  if (!show) return null;
  const canOpen = buyable.length > 0;

  return (
    <div className={`page ${styles.showPage}`}>
      <ShowDetails
        show={show}
        cta={
          <Button block disabled={!canOpen} onClick={onCta} data-testid="select-seats" aria-haspopup={buyable.length > 1 ? "dialog" : undefined}>
            {buyable.length === 0 ? (config.purchasingEnabled ? "Нет билетов в продаже" : "Продажа скоро откроется") : allExternal ? "Купить у оператора" : "Выбрать места"}
          </Button>
        }
      />
      {sheet && <SessionSheet title={show.title} sessions={buyable} onPick={goSeats} onClose={() => { haptic.selection(); setSheet(false); }} />}
    </div>
  );
}
