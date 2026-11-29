import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ApiError, api } from "../api/client";
import type { HallLayout, SeatInventory } from "../api/types";
import PurchaseDone from "../components/PurchaseDone/PurchaseDone";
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
import { haptic, openExternalLink } from "../telegram/webapp";
import { formatDateTime, formatPrice, plural } from "../utils/format";

const formatNumber = (n: number) => new Intl.NumberFormat("ru-RU").format(n).replace(/\u00a0/g, " ");
import { isExternalSale } from "../utils/sales";
import { recommendSeats } from "../utils/bestSeats";
import { summarizeSeats } from "../utils/seatSummary";
import { indexSeats, isFree, minorToMajor, priceTiers, sectorTitles, tierColor } from "../utils/hall";
import { MAX_TICKETS, isBuyable, upcoming } from "../utils/shows";
import styles from "./pages.module.css";

// Область экрана ниже этой высоты (px) — компактная плотность; выше — обычная (экран, как был до компактного режима).
// Порог выбран по расчёту обычной раскладки: шапка + фильтры + строка масштаба + схема ≥ 260 + панель «Лучшие места» + покупка ≈ 700 px
const COMPACT_ON_PX = 700;
const COMPACT_OFF_PX = 730;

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
  const publicCfg = useAsync(() => api.getPublicConfig().catch(() => null), []);
  const purchase = usePurchase();
  const { phase } = purchase;

  // «Лучшие места»: только подсветка и приближение, ничего не выбирается и не резервируется
  // Плотность разметки по РЕАЛЬНОЙ высоте области экрана (родитель = видимая область Telegram), а не по высоте телефона.
  // Состояние экрана при смене плотности не сбрасывается: меняются только классы и расположение блоков, дерево компонентов одно и то же.
  const [screenEl, setScreenEl] = useState<HTMLElement | null>(null);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const host = screenEl?.parentElement;
    if (!host) return;
    const read = () => setCompact((cur) => (cur ? host.clientHeight < COMPACT_OFF_PX : host.clientHeight < COMPACT_ON_PX)); // гистерезис: без дрожания на границе
    read();
    const ro = new ResizeObserver(read);
    ro.observe(host);
    return () => ro.disconnect();
  }, [screenEl]);

  const [bestOpen, setBestOpen] = useState(false);
  const [bestCount, setBestCount] = useState(1); // по умолчанию одно место
  const [best, setBest] = useState<{ ids: string[]; nonce: number; together: boolean; none: boolean } | null>(null);


  // Другой сеанс — другие места и цены: прежний выбор сбрасываем
  useEffect(() => {
    setPicked([]);
    setFilters(new Set());
    setInspect(null);
    setNotice("");
    setBest(null);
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
  // Итог к оплате: если сервер подтвердил промокод — его total_minor (и только он), иначе сумма цен мест из данных сервера
  const payableMinor = totalMinor; // цену считает сервер; клиент лишь сверяет итог (промокоды покупателю не предлагаются)
  const buyLabel = picked.length ? `Купить за ${money(payableMinor)}` : "Купить";
  // Максимум для «Лучших мест»: лимит заказа и реально свободные места
  const maxBest = Math.max(1, Math.min(MAX_TICKETS, inventory ? Object.keys(inventory.seats).filter((id) => isFree(inventory, id)).length : MAX_TICKETS));
  const busyLabel = phase.kind === "creating" ? "Создаём заказ…" : phase.kind === "paying" ? "Ожидаем оплату…" : phase.kind === "verifying" ? "Проверяем оплату…" : undefined;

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
    void purchase.start({ perfId: perf!.id, seatIds: picked, expectedTotalMinor: payableMinor, currency: inventory.currency, staticSource: inventory.source === "fixture" });
  }, [inventory, picked, perf, payableMinor, purchase]);
  const startRef = useRef(startBuy);
  startRef.current = startBuy;

  // Главное действие — фирменная HTML-кнопка внизу экрана (нативная MainButton скрыта в Layout); логика та же: startBuy → openInvoice.

  const runBest = (n: number) => {
    if (!layout || !inventory) return;
    haptic.selection();
    setBestCount(n);
    const r = recommendSeats(layout, inventory, n, filters);
    setBest({ ids: r?.seatIds ?? [], nonce: (best?.nonce ?? 0) + 1, together: r?.together ?? false, none: !r });
  };
  const takeBest = () => {
    if (!best || best.ids.length === 0 || !inventory) return;
    const free = best.ids.filter((id) => isFree(inventory, id));
    setPicked((cur) => [...new Set([...cur, ...free])].slice(0, MAX_TICKETS));
    setBest(null);
    setBestOpen(false); // места подтверждены: панель подбора закрывается, выбор, итог и камера сохраняются
    haptic.notify("success");
  };

  // «Назад» с экрана подтверждения — на афишу, а не обратно к схеме
  useBackOverride(confirmed ? () => navigate("/catalogue", { replace: true }) : null);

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
  // Сеанс продаётся у внешнего оператора: внутреннего выбора мест нет, кнопка «Купить у оператора» — на странице спектакля
  if (show && perf && isExternalSale(perf)) return <Navigate to={`/show/${showId}`} replace />;
  // Ссылка на КОНКРЕТНЫЙ сеанс, который недоступен: честно говорим почему и НЕ подменяем его другим сеансом
  if (show && !perf && wantedPerf) {
    const asked = show.performances.find((p) => p.id === wantedPerf);
    const passed = asked && new Date(asked.starts_at).getTime() <= Date.now();
    const why = !asked ? "Такого сеанса нет. Возможно, ссылка устарела." : asked.status === "cancelled" ? "Этот сеанс отменён." : passed ? "Этот сеанс уже прошёл." : asked.status === "sold_out" ? "Билеты на этот сеанс закончились." : "Продажа билетов на этот сеанс сейчас закрыта.";
    return (
      <div className="page">
        {header}
        <EmptyState
          icon="ticket"
          title="Сеанс недоступен"
          text={why}
          action={<Button onClick={() => navigate(`/show/${showId}`, { replace: true })} data-testid="other-sessions">Другие сеансы спектакля</Button>}
        />
      </div>
    );
  }
  // Прямая ссылка на спектакль без сеанса — выбор сеанса на странице спектакля
  if (show && !perf && sessions.length > 0) return <Navigate to={`/show/${showId}`} replace />;
  if (!show || !perf) {
    return (
      <div className="page">
        {header}
        <EmptyState
          icon="ticket"
          title="Билетов нет"
          text="Нет сеансов в продаже. Новые сеансы появятся в афише."
          action={<Button onClick={() => navigate("/catalogue")}>К афише</Button>}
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
          action={<Button onClick={() => navigate("/catalogue")}>К афише</Button>}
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
    return (
      <PurchaseDone
        order={phase.order}
        fallbackTitle={show.title}
        fallbackStartsAt={perf.starts_at}
        publicSupport={publicCfg.data?.support}
        onDone={() => navigate("/catalogue", { replace: true })}
      />
    );
  }

  // Ход покупки (создаём заказ / ждём оплату / проверяем) показывает сама кнопка: отдельная строка над ней заставляла экран «прыгать»
  const phaseMessage =
    phase.kind === "verifying" && phase.pendingNote
      ? "Платёж обрабатывается. Подтверждаем заказ…"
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

  const legalNode = (
    // Пояснение про ввод имени, почты и телефона убрано; остаётся только согласие с условиями (если ссылки настроены на сервере)
    (publicCfg.data?.terms_url || publicCfg.data?.privacy_url) ? (
    <p className={styles.legal} data-testid="legal">
      {(
        <>
          Нажимая «Оплатить», вы принимаете{" "}
          {publicCfg.data?.terms_url && (
            <a href={publicCfg.data.terms_url} onClick={(e) => { e.preventDefault(); openExternalLink(publicCfg.data!.terms_url!); }}>условия покупки</a>
          )}
          {publicCfg.data?.terms_url && publicCfg.data?.privacy_url && " и "}
          {publicCfg.data?.privacy_url && (
            <a href={publicCfg.data.privacy_url} onClick={(e) => { e.preventDefault(); openExternalLink(publicCfg.data!.privacy_url!); }}>политику конфиденциальности</a>
          )}
          .
        </>
      )}
    </p>
    ) : null
  );

  return (
    <div className={styles.seatScreen} ref={setScreenEl} data-density={compact ? "compact" : "regular"} data-testid="seat-screen">
      {/* Компактная шапка: название и дата сеанса один раз; сеанс выбирают на предыдущем экране */}
      <header className={styles.seatHead}>
        <FitTitle as="h1" className={styles.seatTitle} max={compact ? 16 : 10} min={compact ? 12 : 11} oneLine={compact}>
          {show.title}
        </FitTitle>
        <p className={styles.seatMeta}>
          <span>{formatDateTime(perf.starts_at)}</span>
          {/* Компактная правдивая метка вместо большого баннера: статичная dev-схема или тестовые платежи */}
          {config.devHallFixture && <span className={styles.testPill}>Тестовая схема</span>}
        </p>
      </header>

      {/* Все ценовые категории — в один ряд без прокрутки (сетка на равные колонки); ничего не выбрано = показаны все */}
      <div className={styles.priceFilters} role="group" aria-label="Цена места, рубли" data-count={tiers.length}>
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
            {filters.has(p) ? <Icon name="check" size={12} /> : <span className={styles.priceDot} aria-hidden="true" />}
            <span aria-label={money(p)}>{formatNumber(p / 100)}</span>
          </button>
        ))}
      </div>

      {/* Средняя область прокручивается (схема, сводка, подбор мест), кнопка покупки закреплена внизу и всегда видна */}
      <div className={styles.seatBody} data-testid="seat-body">
      <HallMap layout={layout} inventory={inventory} selected={selected} filters={filters} onSeat={onSeat} recommended={best && best.ids.length ? { ids: best.ids, nonce: best.nonce } : null} />

      <div className={styles.seatBar}>
        {/* Отдельной строки с информацией о месте нет: сводка выбранных мест — одна строка ниже. Для скринридеров нажатое место озвучивается */}
        <p className={styles.srOnly} role="status" aria-live="polite" data-testid="seat-info">
          {inspected && inspectedInv
            ? `${titles[inspected.sector.id]}${inspected.seat.label ? `, ${inspected.seat.label}` : ""} · ${money(inspectedInv.price_minor)} · ${inspectedState}`
            : ""}
        </p>

        {picked.length > 0 ? (
          <details className={styles.sel} data-testid="picked">
            <summary>
              <span className={styles.selCount}>
                {picked.length} {plural(picked.length, ["место", "места", "мест"])}
              </span>
              <span className={styles.selWhere} data-testid="picked-summary">{summarizeSeats(picked.map((sid) => seatIndex.get(sid)!))}</span>
              <strong className={styles.selTotal} data-testid="total">{money(totalMinor)}</strong>
              <Icon name="chevron" size={16} />
            </summary>
            <ul className={styles.pickedList} aria-label="Выбранные места" data-testid="picked-list">
              {picked.map((sid) => {
                const ref = seatIndex.get(sid)!;
                const label = ref.seat.label ? `${titles[ref.sector.id]}, ${ref.seat.label}` : titles[ref.sector.id];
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

        {/* «Лучшие места»: подсказка по свободным местам, ничего не выбирает и не резервирует сама. Открытая панель заменяет белую кнопку:
            строка 1 — ★ «Лучшие места» слева (нажатие закрывает панель), счётчик справа; строка 2 — «Выбрать эти места» на всю ширину */}
        {!bestOpen ? (
          <Button
            block
            variant="light"
            className={styles.bestBtn}
            aria-expanded={false}
            disabled={busy || confirmed}
            data-testid="best-toggle"
            onClick={() => {
              setBestOpen(true);
              runBest(bestCount);
            }}
          >
            <Icon name="star" size={16} /> Лучшие места
          </Button>
        ) : (
          <div className={styles.panel} data-testid="best-panel">
            <div className={styles.panelRow}>
              <button
                type="button"
                className={styles.bestHead}
                aria-expanded={true}
                disabled={busy || confirmed}
                data-testid="best-toggle"
                onClick={() => {
                  setBestOpen(false);
                  setBest(null);
                }}
              >
                <Icon name="star" size={16} /> Лучшие места
              </button>
              <div className={styles.stepper} role="group" aria-label="Сколько мест нужно">
                {/* «−» скрыт при одном месте, но место под него занято: счётчик не «прыгает» */}
                <button type="button" className={styles.stepBtn} style={bestCount <= 1 ? { visibility: "hidden" } : undefined} aria-hidden={bestCount <= 1} tabIndex={bestCount <= 1 ? -1 : 0} disabled={bestCount <= 1} aria-label="Меньше мест" onClick={() => runBest(Math.max(1, bestCount - 1))} data-testid="best-minus">
                  −
                </button>
                <output className={styles.stepValue} aria-live="polite" data-testid="best-count">{bestCount}</output>
                <button type="button" className={styles.stepBtn} disabled={bestCount >= maxBest} aria-label="Больше мест" onClick={() => runBest(Math.min(maxBest, bestCount + 1))} data-testid="best-plus">
                  +
                </button>
              </div>
            </div>
            {best?.none && (
              <p className={styles.panelNote} data-testid="best-result" role="status">
                Свободных мест для такого заказа не нашлось.
              </p>
            )}
            {best && !best.none && (
              <Button block variant="secondary" onClick={takeBest} data-testid="best-take">
                Выбрать эти места
              </Button>
            )}
          </div>
        )}
        {compact && legalNode}
      </div>
      </div>

      <div className={styles.dock} data-testid="buy-dock">
        {phase.kind === "delayed" ? (
          <Button block onClick={purchase.recheck}>
            Проверить ещё раз
          </Button>
        ) : (
          <>
            <Button block fixed disabled={picked.length === 0} loading={busy} busyLabel={busyLabel} onClick={startBuy} data-testid="buy">
              {buyLabel}
            </Button>
            {(phaseMessage || notice) && (
              <p className={`${styles.limit} ${isProblem ? styles.problem : ""}`} role={isProblem ? "alert" : "status"} aria-live="polite" data-testid="purchase-message">
                {phaseMessage || notice}
              </p>
            )}
            {!compact && legalNode}
          </>
        )}
      </div>
    </div>
  );
}
