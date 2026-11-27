import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { getPerformance } from "../api/client";
import type { Performance, Seat, SeatRow, Show } from "../api/types";
import Header from "../components/Header";
import { fmtDateFull } from "../components/ShowCard";

export default function PerformancePage() {
  const { perfId } = useParams();
  const nav = useNavigate();
  const [show, setShow] = useState<Show | null>(null);
  const [perf, setPerf] = useState<Performance | null>(null);
  const [selected, setSelected] = useState<{ row: string; number: number; price: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!perfId) return;
    setLoading(true);
    getPerformance(perfId)
      .then((data) => {
        setShow(data);
        setPerf(data.performance);
        setError("");
      })
      .catch((e) => setError(e.message ?? "Сеанс не найден"))
      .finally(() => setLoading(false));
  }, [perfId]);

  const seatMap: SeatRow[] = perf?.seats ?? [];

  function toggleSeat(rowLabel: string, seatNum: number, price: number) {
    setSelected((prev) => {
      const exists = prev.find((s) => s.row === rowLabel && s.number === seatNum);
      if (exists) return prev.filter((s) => !(s.row === rowLabel && s.number === seatNum));
      return [...prev, { row: rowLabel, number: seatNum, price }];
    });
  }

  const total = selected.reduce((sum, s) => sum + s.price, 0);

  if (loading) return (
    <>
      <Header title="Выбор мест" />
      <div className="page text-center" style={{ paddingTop: 60 }}>Загрузка…</div>
    </>
  );

  if (error || !show || !perf) return (
    <>
      <Header title="Ошибка" />
      <div className="page text-center" style={{ paddingTop: 60 }}>
        <div style={{ fontSize: 48, marginBottom: 12 }}>⚠️</div>
        <h2 style={{ fontSize: 20, textTransform: "uppercase" }}>Сеанс не найден</h2>
        <p className="text-muted mt-16">{error}</p>
        <button className="btn-secondary mt-16" onClick={() => nav(-1)}>
          ← Вернуться назад
        </button>
      </div>
    </>
  );

  return (
    <>
      <Header title="Выбор мест" />
      <div className="page">
        <button className="btn-back" onClick={() => nav(-1)}>
          ← Назад к спектаклю
        </button>

        <h2 style={{ fontSize: 24, textTransform: "uppercase", marginBottom: 4 }}>{show.title}</h2>
        <p className="text-muted" style={{ marginBottom: 20 }}>{fmtDateFull(perf.starts_at)}</p>

        <div className="seat-map-container">
          <div className="seat-map-header">
            <h3>Схема зала</h3>
            <p className="text-muted" style={{ fontSize: 13 }}>Выберите места</p>
          </div>

          <div className="stage">СЦЕНА</div>

          {seatMap.map((row) => (
            <div key={row.row}>
              <div className="seat-row">
                <span className="seat-row-label">{row.row}</span>
                {row.seats.map((seat) => {
                  const isSelected = selected.some((s) => s.row === row.row && s.number === seat.number);
                  const cls = [
                    "seat",
                    seat.status === "occupied" ? "occupied" : "",
                    isSelected ? "selected" : "",
                    seat.is_vip ? "vip" : "",
                  ].filter(Boolean).join(" ");
                  return (
                    <div
                      key={seat.number}
                      className={cls}
                      onClick={() => {
                        if (seat.status !== "occupied") toggleSeat(row.row, seat.number, row.price);
                      }}
                      title={`Ряд ${row.row}, место ${seat.number} · ${row.price} ₽`}
                    >
                      {seat.number}
                    </div>
                  );
                })}
                <span className="seat-row-label" style={{ textAlign: "left" }}>{row.row}</span>
              </div>
            </div>
          ))}

          <div className="seat-legend">
            <div className="legend-item"><div className="legend-box free" />Свободно</div>
            <div className="legend-item"><div className="legend-box selected" />Выбрано</div>
            <div className="legend-item"><div className="legend-box occupied" />Занято</div>
            <div className="legend-item"><div className="legend-box vip" />VIP</div>
          </div>
        </div>

        {selected.length > 0 && (
          <div className="checkout-summary">
            <h3>Ваш выбор</h3>
            {selected.map((s, i) => (
              <div key={i} className="checkout-row">
                <span>Ряд {s.row}, место {s.number}</span>
                <span>{s.price} ₽</span>
              </div>
            ))}
            <div className="checkout-row total">
              <span>Итого</span>
              <span>{total} ₽</span>
            </div>
          </div>
        )}

        <button
          className="btn-primary"
          disabled={selected.length === 0}
          onClick={() => {
            nav("/checkout", {
              state: {
                perfId: perf.id,
                showTitle: show.title,
                perfDate: perf.starts_at,
                seats: selected,
                total,
              },
            });
          }}
        >
          Перейти к оплате {total > 0 && `· ${total} ₽`}
        </button>
      </div>
    </>
  );
}