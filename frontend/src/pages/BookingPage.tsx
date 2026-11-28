import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import SeatMap from "../components/SeatMap/SeatMap";
import Button from "../components/ui/Button";
import Chips from "../components/ui/Chips";
import PageHeader from "../components/ui/PageHeader";
import { EmptyState, ErrorState, Skeleton } from "../components/ui/States";
import { useAsync } from "../hooks/useAsync";
import { haptic } from "../telegram/webapp";
import { formatDayMonth, formatPrice, formatTime, formatWeekday, plural, sceneLabel } from "../utils/format";
import { buildSeatMap, parseSeatIds, sortSeats, type Seat } from "../utils/seats";
import { MAX_TICKETS, isBuyable, upcoming } from "../utils/shows";
import styles from "./pages.module.css";

export default function BookingPage() {
  const { id } = useParams();
  const showId = Number(id);
  const [params, setParams] = useSearchParams(); // ?perf=12&seats=1-2,1-3
  const navigate = useNavigate();
  const { data: show, loading, error, reload } = useAsync(() => api.getShow(showId), [showId]);

  const sessions = useMemo(() => upcoming(show?.performances).filter(isBuyable), [show]);
  const wantedPerf = Number(params.get("perf")) || undefined;
  const perf = sessions.find((p) => p.id === wantedPerf) ?? sessions[0];

  const seatMap = useMemo(() => (perf ? buildSeatMap(perf) : []), [perf]);
  // Выбор мест — временное состояние экрана; в адресе дублируем только номера мест (без личных данных)
  const [picked, setPicked] = useState<Seat[]>([]);
  const [limitHit, setLimitHit] = useState(false);

  // Сеанс сменился → прежний выбор больше не подходит (другая схема и цены): сбрасываем, а мест из адреса берём заново
  useEffect(() => {
    setPicked(perf ? parseSeatIds(params.get("seats"), seatMap, MAX_TICKETS) : []);
    setLimitHit(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [perf?.id]);

  const selectedIds = useMemo(() => new Set(picked.map((s) => s.id)), [picked]);
  const total = picked.reduce((sum, s) => sum + s.price, 0);

  const syncUrl = (seats: Seat[]) => {
    const next = new URLSearchParams();
    if (perf) next.set("perf", String(perf.id));
    if (seats.length) next.set("seats", sortSeats(seats).map((s) => s.id).join(","));
    setParams(next, { replace: true });
  };

  const toggle = (seat: Seat) => {
    if (!seat.available) return;
    if (selectedIds.has(seat.id)) {
      haptic.selection();
      const next = picked.filter((s) => s.id !== seat.id);
      setPicked(next);
      setLimitHit(false);
      syncUrl(next);
    } else if (picked.length >= MAX_TICKETS) {
      haptic.notify("warning");
      setLimitHit(true);
    } else {
      haptic.selection();
      const next = [...picked, seat];
      setPicked(next);
      setLimitHit(false);
      syncUrl(next);
    }
  };

  const changeSession = (perfId: number) => {
    setPicked([]);
    setLimitHit(false);
    setParams(new URLSearchParams({ perf: String(perfId) }), { replace: true });
  };

  return (
    <div className="page">
      <PageHeader
        title={show ? show.title : loading ? "Загрузка…" : "Билеты"}
        subtitle={show ? `Выбор мест · ${show.age_rating}+` : " "}
      />

      {loading && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Skeleton height={40} />
          <Skeleton height={260} />
        </div>
      )}

      {error && <ErrorState error={error} onRetry={reload} />}

      {show && !perf && (
        <EmptyState
          icon="ticket"
          title="Билетов нет"
          text="Нет сеансов в продаже. Новые сеансы появятся в афише."
          action={<Button onClick={() => navigate("/")}>К афише</Button>}
        />
      )}

      {show && perf && (
        <>
          <section aria-label="Сеанс">
            {sessions.length > 1 && (
              <Chips
                label="Сеанс"
                value={String(perf.id)}
                onChange={(v) => changeSession(Number(v))}
                options={sessions.map((p) => ({
                  value: String(p.id),
                  label: `${formatDayMonth(p.starts_at)} · ${formatWeekday(p.starts_at)} ${formatTime(p.starts_at)}`,
                }))}
              />
            )}
            <p className={styles.sessionLine}>
              {formatDayMonth(perf.starts_at)}, {formatWeekday(perf.starts_at)}, {formatTime(perf.starts_at)} ·{" "}
              {sceneLabel(perf.scene)}
            </p>
          </section>

          <p className={styles.demoNote} role="note">
            Демонстрационная схема зала: это не план реального зала, и места здесь не бронируются. Выбрать и
            подтвердить места нужно в билетной системе.
          </p>

          <SeatMap perf={perf} map={seatMap} selected={selectedIds} onToggle={toggle} />

          <div className="sticky-cta" style={{ marginTop: 18 }}>
            <p className={styles.limit} role="status" aria-live="polite">
              {limitHit ? `Не больше ${MAX_TICKETS} мест за раз.` : ""}
            </p>
            <div className={styles.pickedLine} data-testid="picked">
              <span>
                {picked.length
                  ? `${picked.length} ${plural(picked.length, ["место", "места", "мест"])}: ${sortSeats(picked)
                      .map((s) => `${s.row}·${s.number}`)
                      .join(", ")}`
                  : "Места не выбраны"}
              </span>
              <strong data-testid="total">{picked.length ? formatPrice(total) : "—"}</strong>
            </div>
            <Button
              block
              disabled={picked.length === 0}
              onClick={() =>
                navigate(
                  `/payment/${showId}?perf=${perf.id}&seats=${sortSeats(picked)
                    .map((s) => s.id)
                    .join(",")}`,
                )
              }
            >
              Продолжить
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
