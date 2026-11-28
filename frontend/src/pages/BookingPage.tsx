import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ApiError, api } from "../api/client";
import type { HallLayout, SeatInventory } from "../api/types";
import HallMap from "../components/HallMap/HallMap";
import { useBackOverride } from "../components/Layout/BackContext";
import Button from "../components/ui/Button";
import FitTitle from "../components/ui/FitTitle";
import Icon from "../components/ui/Icon";
import PageHeader from "../components/ui/PageHeader";
import { EmptyState, ErrorState, Skeleton } from "../components/ui/States";
import { config } from "../config";
import { useAsync } from "../hooks/useAsync";
import { usePurchase } from "../hooks/usePurchase";
import { haptic, isInTelegram, mainButton } from "../telegram/webapp";
import { formatDateTime, formatPrice, plural } from "../utils/format";
import { indexSeats, isFree, minorToMajor, priceTiers, sectorTitles, tierColor } from "../utils/hall";
import { MAX_TICKETS, isBuyable, upcoming } from "../utils/shows";
import styles from "./pages.module.css";

const money = (minor: number) => formatPrice(minorToMajor(minor));

/**
 * Схема и места сеанса. Сначала схема: если её нет (backend ещё не отдаёт зал → 404/501, либо для сеанса схемы нет),
 * места не запрашиваем и показываем «Схема зала недоступна», а не сырую ошибку сервера.
 */
async function loadHall(perfId: number): Promise<[HallLayout, SeatInventory] | [null, null]> {
  try {
    const layout = await api.purchase.getHall(perfId);
    if (!layout) return [null, null];
    return [layout, await api.purchase.getSeats(perfId)];
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 501)) return [null, null];
    throw e;
  }
}

/**
 * Выбор мест и покупка на одном экране: схема зала → список выбранных мест и итог → «Купить»
 * (нативная MainButton Telegram → нативное окно оплаты). Отдельной страницы оформления нет.
 */
export default function BookingPage() {
  const { id } = useParams();
  const showId = Number(id);
  const [params] = useSearchParams(); // ?perf=12
  const navigate = useNavigate();
  const { data: show, loading, error, reload } = useAsync(() => api.getShow(showId), [showId]);

  // Сеанс выбирают на экране спектакля и передают в адресе ?perf=. Здесь его не меняют: «Назад» возвращает к выбору.
  const sessions = useMemo(() => upcoming(show?.performances).filter(isBuyable), [show]);
  const wantedPerf = Number(params.get("perf")) || undefined;
  const perf = sessions.find((p) => p.id === wantedPerf);

  // Схема и места конкретного сеанса. Пока покупка не включена, ничего не запрашиваем.
  const hall = useAsync(
    () =>
      perf && config.purchasingEnabled
        ? loadHall(perf.id)
        : Promise.resolve(null),
    [perf?.id, config.purchasingEnabled],
  );
  const layout = hall.data?.[0] ?? null;
  const inventory = hall.data?.[1] ?? null;
  const seatIndex = useMemo(() => (layout ? indexSeats(layout) : null), [layout]);
  const titles = useMemo(() => (layout ? sectorTitles(layout) : {}), [layout]);
  const tiers = useMemo(() => (inventory ? priceTiers(inventory) : []), [inventory]);

  // Выбор — временное состояние экрана (в адрес и хранилище не пишется)
  const [picked, setPicked] = useState<string[]>([]);
  const [filters, setFilters] = useState<ReadonlySet<number>>(new Set());
  const [inspect, setInspect] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const purchase = usePurchase();
  const { phase } = purchase;

  // Другой сеанс — другие места и цены: прежний выбор сбрасываем
  useEffect(() => {
    setPicked([]);
    setFilters(new Set());
    setInspect(null);
    setNotice("");
    purchase.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [perf?.id]);

  // Места, ставшие недоступными после обновления данных, из выбора убираем
  useEffect(() => {
    if (!inventory) return;
    setPicked((cur) => {
      const next = cur.filter((sid) => isFree(inventory, sid));
      if (next.length !== cur.length) setNotice("Некоторые выбранные места уже заняты — мы убрали их из выбора.");
      return next.length === cur.length ? cur : next;
    });
  }, [inventory]);

  // После отказа «места заняты» обновляем доступность
  const lastErr = useRef<string | null>(null);
  useEffect(() => {
    if (phase.kind === "error" && phase.unavailableSeatIds && lastErr.current !== phase.message + phase.unavailableSeatIds.join()) {
      lastErr.current = phase.message + phase.unavailableSeatIds.join();
      hall.reload();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const selected = useMemo(() => new Set(picked), [picked]);
  const totalMinor = inventory ? picked.reduce((sum, sid) => sum + (inventory.seats[sid]?.price_minor ?? 0), 0) : 0;
  const busy = phase.kind === "creating" || phase.kind === "paying" || phase.kind === "verifying";
  const confirmed = phase.kind === "confirmed";
  const buyLabel = picked.length ? `Купить за ${money(totalMinor)}` : "Купить";

  const onSeat = useCallback(
    (seatId: string, direct: boolean) => {
      if (!inventory) return;
      setInspect(seatId);
      if (!direct || busy || confirmed) return;
      // Любое действие с местами убирает прежнее сообщение об ошибке/отмене (оно не должно висеть и повторяться)
      if (phase.kind === "error" || phase.kind === "cancelled" || phase.kind === "failed") purchase.reset();
      if (selected.has(seatId)) {
        haptic.selection();
        setPicked((cur) => cur.filter((x) => x !== seatId));
        setNotice("");
        return;
      }
      if (!isFree(inventory, seatId)) return; // занятое место выбрать нельзя
      const price = inventory.seats[seatId].price_minor;
      if (filters.size > 0 && !filters.has(price)) return; // скрыто фильтром цены
      if (picked.length >= MAX_TICKETS) {
        haptic.notify("warning");
        setNotice(`Не больше ${MAX_TICKETS} мест за один заказ.`);
        return;
      }
      haptic.selection();
      setNotice("");
      setPicked((cur) => [...cur, seatId]);
    },
    [inventory, busy, confirmed, selected, filters, picked.length, phase.kind, purchase],
  );

  const toggleFilter = (price: number) => {
    haptic.selection();
    setFilters((cur) => {
      const next = new Set(cur);
      if (next.has(price)) next.delete(price);
      else next.add(price);
      return next;
    });
  };

  const startBuy = useCallback(() => {
    if (!inventory || picked.length === 0) return;
    setNotice("");
    void purchase.start({ perfId: perf!.id, seatIds: picked, expectedTotalMinor: totalMinor, currency: inventory.currency, staticSource: inventory.source === "fixture" });
  }, [inventory, picked, perf, totalMinor, purchase]);
  const startRef = useRef(startBuy);
  startRef.current = startBuy;

  // ---------- Нативная MainButton Telegram ----------
  const nativeMain = isInTelegram() && mainButton.available();
  const mainVisible = nativeMain && !!layout && !!inventory && picked.length > 0 && !confirmed && phase.kind !== "delayed";
  useEffect(() => {
    if (!mainVisible) return;
    const onMain = () => {
      haptic.impact("light");
      startRef.current();
    };
    mainButton.show(onMain);
    return () => mainButton.hide(onMain);
  }, [mainVisible]);
  useEffect(() => {
    if (mainVisible) mainButton.set({ text: buyLabel, active: !busy, progress: busy });
  }, [mainVisible, buyLabel, busy]);

  // «Назад» с экрана подтверждения — на афишу, а не обратно к схеме
  useBackOverride(confirmed ? () => navigate("/", { replace: true }) : null);

  // ---------- Состояния экрана ----------
  const header = (
    <PageHeader
      title={show ? show.title : loading ? "Загрузка…" : "Билеты"}
      subtitle={show ? `Выбор мест · ${show.age_rating}+` : " "}
    />
  );

  if (loading) {
    return (
      <div className="page">
        {header}
        <Skeleton height={40} style={{ marginBottom: 12 }} />
        <Skeleton height={300} />
      </div>
    );
  }
  if (error) {
    return (
      <div className="page">
        {header}
        <ErrorState error={error} onRetry={reload} />
      </div>
    );
  }
  // Нет выбранного сеанса (прямая ссылка без ?perf= или сеанс уже недоступен) — просим выбрать его на экране спектакля
  if (show && !perf && sessions.length > 0) return <Navigate to={`/show/${showId}`} replace />;
  if (!show || !perf) {
    return (
      <div className="page">
        {header}
        <EmptyState
          icon="ticket"
          title="Билетов нет"
          text="Нет сеансов в продаже. Новые сеансы появятся в афише."
          action={<Button onClick={() => navigate("/")}>К афише</Button>}
        />
      </div>
    );
  }
  if (!config.purchasingEnabled) {
    return (
      <div className="page">
        {header}
        <EmptyState
          icon="ticket"
          title="Продажа билетов скоро откроется"
          text="Онлайн-покупка в приложении пока не подключена. Следите за анонсами театра."
          action={<Button onClick={() => navigate("/")}>К афише</Button>}
        />
      </div>
    );
  }
  if (hall.loading) {
    return (
      <div className="page">
        {header}
        <Skeleton height={40} style={{ marginBottom: 12 }} />
        <Skeleton height={320} />
      </div>
    );
  }
  if (hall.error) {
    return (
      <div className="page">
        {header}
        <ErrorState error={hall.error} onRetry={hall.reload} />
      </div>
    );
  }
  if (!layout || !inventory || !seatIndex) {
    return (
      <div className="page">
        {header}
        <EmptyState
          icon="ticket"
          title="Схема зала недоступна"
          text="Для этого сеанса выбрать места в приложении пока нельзя. Попробуйте другой сеанс или загляните позже."
          action={<Button onClick={() => navigate(`/show/${showId}`)}>К спектаклю</Button>}
        />
      </div>
    );
  }

  // ---------- Покупка подтверждена сервером ----------
  if (phase.kind === "confirmed") {
    const order = phase.order;
    return (
      <div className="page">
        <div className={styles.done} role="status">
          <span className={styles.doneIcon}>
            <Icon name="check" size={26} />
          </span>
          <h2>Билеты куплены</h2>
          <p>
            {show.title}
            <br />
            {formatDateTime(perf.starts_at)}
          </p>
          <ul className={styles.seatList} data-testid="tickets">
            {(order.tickets ?? []).map((t) => {
              const ref = seatIndex.get(t.seat_id);
              const label = t.seat_label || (ref ? titles[ref.sector.id] : "Место");
              return (
                <li key={t.id}>
                  <span>{label}</span>
                  <span>{money(t.price_minor)}</span>
                </li>
              );
            })}
          </ul>
          <p className={styles.doneTotal}>Оплачено: {money(order.total_minor)}</p>
          {(order.test_mode || config.paymentTestMode) && (
            <p className={styles.testNote}>Тестовая покупка: деньги не списывались, билеты недействительны.</p>
          )}
          <Button block onClick={() => navigate("/", { replace: true })}>
            К афише
          </Button>
        </div>
      </div>
    );
  }

  const phaseMessage =
    phase.kind === "paying"
      ? "Ожидаем оплату в Telegram…"
      : phase.kind === "verifying"
        ? phase.pendingNote
          ? "Платёж обрабатывается. Подтверждаем заказ…"
          : "Подтверждаем оплату…"
        : phase.kind === "delayed"
          ? "Платёж обрабатывается, подтверждения заказа пока нет. Билеты появятся после него — не оплачивайте повторно."
          : phase.kind === "cancelled"
            ? "Оплата отменена. Деньги не списаны."
            : phase.kind === "failed" || phase.kind === "error"
              ? phase.message
              : "";
  const isProblem = phase.kind === "failed" || phase.kind === "error" || phase.kind === "cancelled";

  const inspected = inspect ? seatIndex.get(inspect) : null;
  const inspectedInv = inspect ? inventory.seats[inspect] : undefined;
  const inspectedState = inspect && selected.has(inspect) ? "выбрано" : inspectedInv?.status === "free" ? "свободно" : "занято";

  const tierColors = tiers.map((p, i) => tierColor(layout, p, i));

  return (
    <div className={styles.seatScreen}>
      {/* Компактная шапка: название и дата сеанса один раз; сеанс выбирают на предыдущем экране */}
      <header className={styles.seatHead}>
        <FitTitle as="h1" className={styles.seatTitle} max={10}>
          {show.title}
        </FitTitle>
        <p className={styles.seatMeta}>
          <span>{formatDateTime(perf.starts_at)}</span>
          {/* Компактная правдивая метка вместо большого баннера: статичная dev-схема или тестовые платежи */}
          {(config.devHallFixture || config.paymentTestMode) && (
            <span className={styles.testPill}>{config.devHallFixture ? "Тестовая схема" : "Тестовый режим"}</span>
          )}
        </p>
      </header>

      {/* Пять ценовых категорий видны сразу (переносятся на вторую строку); ничего не выбрано = показаны все */}
      <div className={styles.priceFilters} role="group" aria-label="Цена места">
        {tiers.map((p, i) => (
          <button
            key={p}
            type="button"
            className={styles.priceChip}
            data-price={p}
            aria-pressed={filters.has(p)}
            style={{ "--c": tierColors[i] } as React.CSSProperties}
            onClick={() => toggleFilter(p)}
          >
            {filters.has(p) ? <Icon name="check" size={13} /> : <span className={styles.priceDot} aria-hidden="true" />}
            {money(p)}
          </button>
        ))}
      </div>

      <HallMap layout={layout} inventory={inventory} selected={selected} filters={filters} onSeat={onSeat} />

      <div className={styles.seatBar}>
        {/* Информация о месте появляется после нажатия; пока места не трогали, строка не занимает высоту */}
        <p className={styles.seatInfo} role="status" aria-live="polite" data-testid="seat-info">
          {inspected && inspectedInv
            ? `${titles[inspected.sector.id]}${inspected.seat.label ? `, ${inspected.seat.label}` : ""} · ${money(inspectedInv.price_minor)} · ${inspectedState}`
            : ""}
        </p>
        {(phaseMessage || notice) && (
          <p className={`${styles.limit} ${isProblem ? styles.problem : ""}`} role={isProblem ? "alert" : "status"} aria-live="polite" data-testid="purchase-message">
            {phaseMessage || notice}
          </p>
        )}

        {picked.length > 0 ? (
          <details className={styles.sel} data-testid="picked">
            <summary>
              <span>
                {picked.length} {plural(picked.length, ["место", "места", "мест"])}
              </span>
              <strong data-testid="total">{money(totalMinor)}</strong>
              <Icon name="chevron" size={16} />
            </summary>
            <ul className={styles.pickedList} aria-label="Выбранные места" data-testid="picked-list">
              {picked.map((sid) => {
                const ref = seatIndex.get(sid)!;
                const label = ref.seat.label || titles[ref.sector.id];
                return (
                  <li key={sid}>
                    <span>{label}</span>
                    <span>{money(inventory.seats[sid].price_minor)}</span>
                    <button type="button" disabled={busy} data-picked={sid} aria-label={`Убрать место: ${label}, ${money(inventory.seats[sid].price_minor)}`} onClick={() => onSeat(sid, true)}>
                      <Icon name="close" size={14} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </details>
        ) : (
          <div className={styles.selEmpty} data-testid="picked">
            <span>Места не выбраны</span>
            <strong data-testid="total">—</strong>
          </div>
        )}

        {phase.kind === "delayed" ? (
          <Button block onClick={purchase.recheck}>
            Проверить ещё раз
          </Button>
        ) : (
          !nativeMain && (
            <Button block disabled={picked.length === 0} loading={busy} onClick={startBuy}>
              {buyLabel}
            </Button>
          )
        )}
      </div>
    </div>
  );
}
