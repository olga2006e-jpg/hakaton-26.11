import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import Button from "../components/ui/Button";
import Icon from "../components/ui/Icon";
import PageHeader from "../components/ui/PageHeader";
import { EmptyState, ErrorState, Skeleton } from "../components/ui/States";
import { useAsync } from "../hooks/useAsync";
import { haptic, isInTelegram, mainButton, openExternalLink } from "../telegram/webapp";
import { formatDateTime, formatPrice, plural, sceneLabel } from "../utils/format";
import { ticketUrl } from "../utils/links";
import { buildSeatMap, parseSeatIds, seatLabel, sortSeats } from "../utils/seats";
import { MAX_TICKETS, isBuyable } from "../utils/shows";
import styles from "./pages.module.css";

/**
 * Передача в билетную систему. Мы НЕ принимаем оплату и ничего не бронируем:
 * показываем сводку демо-выбора и открываем внешнюю ссылку через Telegram.WebApp.openLink.
 * Никаких личных данных (почта, карта) здесь не запрашивается.
 */
export default function PaymentPage() {
  const { id } = useParams();
  const showId = Number(id);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { data: show, loading, error, reload } = useAsync(() => api.getShow(showId), [showId]);
  const [opened, setOpened] = useState(false);

  const perf = show?.performances.find((p) => p.id === Number(params.get("perf")));
  const seats = useMemo(
    () => (perf ? sortSeats(parseSeatIds(params.get("seats"), buildSeatMap(perf), MAX_TICKETS)) : []),
    [perf, params],
  );
  const url = perf && isBuyable(perf) ? ticketUrl(perf) : null;
  const ready = !!show && !!perf && !!url && seats.length > 0;
  const total = seats.reduce((sum, s) => sum + s.price, 0);

  const open = () => {
    if (!url) return;
    openExternalLink(url);
    setOpened(true);
  };
  const openRef = useRef(open);
  openRef.current = open;

  // Нативная MainButton Telegram — основное действие. В браузере её нет → ниже рисуем обычную кнопку.
  const nativeMain = ready && isInTelegram() && mainButton.available();
  useEffect(() => {
    if (!nativeMain) return;
    const onMain = () => {
      haptic.impact("light");
      openRef.current();
    };
    mainButton.show("Перейти к билетной системе", onMain);
    return () => mainButton.hide(onMain);
  }, [nativeMain]);

  if (loading) {
    return (
      <div className="page">
        <PageHeader title="Оформление" />
        <Skeleton height={200} />
      </div>
    );
  }
  if (error) {
    return (
      <div className="page">
        <ErrorState error={error} onRetry={reload} />
      </div>
    );
  }
  if (!show) return null;

  if (!ready) {
    return (
      <div className="page">
        <EmptyState
          icon="ticket"
          title="Выбор устарел"
          text="Сеанс или места недоступны. Выберите их заново."
          action={<Button onClick={() => navigate(`/booking/${showId}`, { replace: true })}>Выбрать места</Button>}
        />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader title="Оформление" subtitle="Шаг перед билетной системой" />

      <section className={styles.summary} aria-label="Ваш выбор">
        <h2 className={styles.summaryTitle}>{show.title}</h2>
        <div className={styles.row}>
          <span>Когда</span>
          <span>{formatDateTime(perf!.starts_at)}</span>
        </div>
        <div className={styles.row}>
          <span>Где</span>
          <span>{sceneLabel(perf!.scene)}</span>
        </div>
        <div className={styles.row}>
          <span>Демо-места</span>
          <span data-testid="seats">
            {seats.length} {plural(seats.length, ["место", "места", "мест"])}
          </span>
        </div>
        <ul className={styles.seatList}>
          {seats.map((s) => (
            <li key={s.id}>
              <span>{seatLabel(s)}</span>
              <span>{formatPrice(s.price)}</span>
            </li>
          ))}
        </ul>
        <div className={styles.totalRow}>
          <span>Ориентировочно</span>
          <strong data-testid="est-total">{formatPrice(total)}</strong>
        </div>
      </section>

      <div className="section">
        <p className={styles.notice}>
          <Icon name="lock" size={18} />
          <span>
            Это демонстрация. Места не забронированы, оплата здесь не производится, личные данные не собираются.
            Итоговые места и цену подтверждает билетная система — выберите их там.
          </span>
        </p>
      </div>

      {opened && (
        <p className={styles.notice} role="status" style={{ marginTop: 12 }}>
          <Icon name="pin" size={18} />
          <span>Страница билетной системы открыта в отдельном окне. Заказ ещё не оформлен — это происходит там.</span>
        </p>
      )}

      {!nativeMain && (
        <div className="sticky-cta" style={{ marginTop: 24 }}>
          <Button block onClick={open}>
            Перейти к билетной системе
          </Button>
        </div>
      )}
    </div>
  );
}
