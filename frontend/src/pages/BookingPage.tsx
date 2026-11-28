import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ApiError, api } from "../api/client";
import type { HallLayout, PromoQuote, SeatInventory } from "../api/types";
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
  const publicCfg = useAsync(() => api.getPublicConfig().catch(() => null), []);
  const purchase = usePurchase();
  const { phase } = purchase;

  // «Лучшие места»: только подсветка и приближение, ничего не выбирается и не резервируется
  const [bestOpen, setBestOpen] = useState(false);
  const [bestCount, setBestCount] = useState(2);
  const [best, setBest] = useState<{ ids: string[]; nonce: number; together: boolean; none: boolean } | null>(null);

  // Промокод: проверяет и считает скидку только сервер (quotePromo). Клиент лишь показывает присланные суммы.
  const [step, setStep] = useState<"seats" | "checkout">("seats"); // checkout — компактный шаг перед окном оплаты (промокод и итог)
  const [promoInput, setPromoInput] = useState("");
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoError, setPromoError] = useState("");
  const [promo, setPromo] = useState<PromoQuote | null>(null);

  // Другой сеанс — другие места и цены: прежний выбор сбрасываем
  useEffect(() => {
    setPicked([]);
    setFilters(new Set());
    setInspect(null);
    setNotice("");
    setBest(null);
    setPromo(null);
    setPromoError("");
    purchase.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [perf?.id]);

  // Другой набор мест — прежняя проверка промокода недействительна (сумма изменилась): просим применить заново
  const pickedKey = picked.join(",");
  useEffect(() => {
    setPromo((cur) => {
      if (cur) setPromoError("Состав заказа изменился. Примените промокод ещё раз.");
      return null;
    });
  }, [pickedKey]);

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
  const payableMinor = promo?.valid ? promo.total_minor : totalMinor;
  // Промокоды включены → перед окном оплаты есть шаг «Оформление»; иначе оплата открывается сразу
  const hasCheckoutStep = config.promoEnabled;
  const buyLabel = picked.length ? (hasCheckoutStep ? `Оформить за ${money(totalMinor)}` : `Купить за ${money(payableMinor)}`) : "Купить";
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
    if (hasCheckoutStep && step === "seats") {
      setStep("checkout"); // сначала шаг оформления: промокод и итоговая сумма; счёт в Telegram создаётся только после него
      return;
    }
    void purchase.start({ perfId: perf!.id, seatIds: picked, expectedTotalMinor: payableMinor, currency: inventory.currency, staticSource: inventory.source === "fixture", promoCode: promo?.valid ? promo.code : undefined });
  }, [inventory, picked, perf, payableMinor, purchase, promo, hasCheckoutStep, step]);
  const startRef = useRef(startBuy);
  startRef.current = startBuy;

  // Главное действие — фирменная HTML-кнопка внизу экрана (нативная MainButton скрыта в Layout); логика та же: startBuy → openInvoice.

  const applyPromo = async () => {
    const code = promoInput.trim();
    if (!code || !perf || picked.length === 0 || promoBusy) return;
    setPromoBusy(true);
    setPromoError("");
    try {
      const q = await api.purchase.quotePromo(perf.id, picked, code);
      if (!q.valid) {
        setPromo(null);
        setPromoError(q.message || "Промокод не подходит.");
        haptic.notify("error");
      } else if (q.currency !== inventory?.currency || q.subtotal_minor !== totalMinor || q.total_minor < 0 || q.total_minor > q.subtotal_minor) {
        // Ответ не сходится с тем, что видит зритель, — скидку не применяем
        setPromo(null);
        setPromoError("Не удалось подтвердить скидку. Попробуйте ещё раз.");
      } else {
        setPromo(q);
        haptic.notify("success");
      }
    } catch (e) {
      setPromo(null);
      setPromoError(
        e instanceof ApiError && (e.status === 404 || e.status === 501)
          ? "Промокоды пока недоступны."
          : e instanceof ApiError && e.status === 429
            ? "Слишком много попыток. Попробуйте чуть позже."
            : "Не удалось проверить промокод. Попробуйте ещё раз.",
      );
    } finally {
      setPromoBusy(false);
    }
  };
  const removePromo = () => {
    setPromo(null);
    setPromoError("");
    setPromoInput("");
  };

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
    haptic.notify("success");
  };

  // «Назад» с экрана подтверждения — на афишу, а не обратно к схеме
  useBackOverride(confirmed ? () => navigate("/", { replace: true }) : step === "checkout" && !busy ? () => setStep("seats") : null);

  // Места стали недоступны или цена изменилась — возвращаем к выбору мест, где это видно
  useEffect(() => {
    if (step === "checkout" && phase.kind === "error" && (phase.unavailableSeatIds || phase.newTotalMinor != null)) setStep("seats");
  }, [phase, step]);
  // Выбор мест опустел (например, места заняты) — шаг оформления без мест не нужен
  useEffect(() => {
    if (step === "checkout" && picked.length === 0) setStep("seats");
  }, [step, picked.length]);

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
    return (
      <PurchaseDone
        order={phase.order}
        fallbackTitle={show.title}
        fallbackStartsAt={perf.starts_at}
        publicSupport={publicCfg.data?.support}
        onDone={() => navigate("/", { replace: true })}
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
    <p className={styles.legal} data-testid="legal">
      Имя, почту и телефон для билетов вы укажете в окне оплаты Telegram.
      {(publicCfg.data?.terms_url || publicCfg.data?.privacy_url) && (
        <>
          {" "}Нажимая «Оплатить», вы принимаете{" "}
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
  );

  if (step === "checkout" && picked.length > 0) {
    const discount = promo?.valid ? promo.discount_minor : 0;
    return (
      <div className={styles.seatScreen}>
        <header className={styles.seatHead}>
          <FitTitle as="h1" className={styles.seatTitle} max={10}>
            {show.title}
          </FitTitle>
          <p className={styles.seatMeta}>
            <span>{formatDateTime(perf.starts_at)}</span>
          </p>
        </header>
        <div className={styles.checkout} data-testid="checkout">
          <h2 className={styles.checkoutTitle}>Оформление заказа</h2>
          <ul className={styles.pickedList} aria-label="Выбранные места" data-testid="checkout-seats">
            {picked.map((sid) => {
              const ref = seatIndex.get(sid)!;
              const label = ref.seat.label ? `${titles[ref.sector.id]}, ${ref.seat.label}` : titles[ref.sector.id];
              return (
                <li key={sid}>
                  <span>{label}</span>
                  <span>{money(inventory.seats[sid].price_minor)}</span>
                </li>
              );
            })}
          </ul>

          {promo?.valid ? (
            <div className={styles.promoApplied} data-testid="promo-panel">
              <span>Промокод <b>{promo.code}</b> применён</span>
              <Button size="sm" variant="secondary" onClick={removePromo} disabled={busy} data-testid="promo-remove">
                Убрать
              </Button>
            </div>
          ) : (
            <form
              className={styles.promoForm}
              data-testid="promo-panel"
              onSubmit={(e) => {
                e.preventDefault();
                void applyPromo();
              }}
            >
              <input
                className={styles.input}
                value={promoInput}
                onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                placeholder="Промокод"
                aria-label="Промокод"
                autoCapitalize="characters"
                autoComplete="off"
                maxLength={32}
                disabled={busy}
                aria-invalid={promoError ? true : undefined}
                data-testid="promo-input"
              />
              <Button size="sm" type="submit" loading={promoBusy} disabled={!promoInput.trim() || busy} data-testid="promo-apply">
                Применить
              </Button>
            </form>
          )}
          {promoError && (
            <p className={styles.fieldError} role="alert" data-testid="promo-error">
              {promoError}
            </p>
          )}

          <dl className={styles.promoRows} data-testid="promo-rows">
            <div><dt>Сумма</dt><dd data-testid="promo-subtotal">{money(totalMinor)}</dd></div>
            {discount > 0 && <div><dt>Скидка</dt><dd data-testid="promo-discount">−{money(discount)}</dd></div>}
            <div><dt>К оплате</dt><dd data-testid="promo-total"><strong>{money(payableMinor)}</strong></dd></div>
          </dl>

          {phase.kind === "delayed" ? (
            <Button block fixed onClick={purchase.recheck}>
              Проверить ещё раз
            </Button>
          ) : (
            <>
              <Button block fixed loading={busy} busyLabel={busyLabel} onClick={startBuy} data-testid="buy">
                {`Оплатить ${money(payableMinor)}`}
              </Button>
              <Button block fixed variant="secondary" disabled={busy} onClick={() => setStep("seats")} data-testid="checkout-back">
                Изменить места
              </Button>
              {(phaseMessage || notice) && (
                <p className={`${styles.limit} ${isProblem ? styles.problem : ""}`} role={isProblem ? "alert" : "status"} aria-live="polite" data-testid="purchase-message">
                  {phaseMessage || notice}
                </p>
              )}
              {legalNode}
            </>
          )}
        </div>
      </div>
    );
  }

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

      <HallMap layout={layout} inventory={inventory} selected={selected} filters={filters} onSeat={onSeat} recommended={best && best.ids.length ? { ids: best.ids, nonce: best.nonce } : null} />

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

        {/* Лучшие места: подсказка по свободным местам; ничего не выбирает и не резервирует сама */}
        {/* Лучшие места — главное действие наравне с покупкой: большая белая кнопка. Подсказка по свободным местам, ничего не резервирует */}
        <Button
          block
          variant="light"
          className={styles.bestBtn}
          aria-expanded={bestOpen}
          disabled={busy || confirmed}
          data-testid="best-toggle"
          onClick={() => {
            if (bestOpen) {
              setBestOpen(false);
              setBest(null);
            } else {
              setBestOpen(true);
              runBest(bestCount);
            }
          }}
        >
          <Icon name="star" size={16} /> Лучшие места
        </Button>
        {bestOpen && (
          <div className={styles.panel} data-testid="best-panel">
            <div className={styles.panelRow} role="group" aria-label="Сколько мест нужно">
              <span>Сколько мест?</span>
              {[1, 2, 3, 4].map((n) => (
                <button key={n} type="button" className={styles.count} aria-pressed={bestCount === n} data-count={n} onClick={() => runBest(n)}>
                  {n}
                </button>
              ))}
            </div>
            {best && (
              <p className={styles.panelNote} data-testid="best-result" role="status">
                {best.none
                  ? "Свободных мест для такого заказа не нашлось."
                  : `${best.together ? "Рядом друг с другом" : "Ближайшие свободные места"}: ближе к сцене и к центру. Это подсказка, а не гарантия обзора.`}
                {!best.none && (
                  <Button size="sm" variant="secondary" onClick={takeBest} data-testid="best-take">
                    Выбрать эти места
                  </Button>
                )}
              </p>
            )}
          </div>
        )}
        {phase.kind === "delayed" ? (
          <Button block onClick={purchase.recheck}>
            Проверить ещё раз
          </Button>
        ) : (
          <>
            <Button block fixed disabled={picked.length === 0} loading={busy} busyLabel={busyLabel} onClick={startBuy} data-testid="buy">
              {buyLabel}
            </Button>
            {!hasCheckoutStep && legalNode}
          </>
        )}
      </div>
    </div>
  );
}
