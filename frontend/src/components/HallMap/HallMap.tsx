import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { HallLayout, SeatInventory } from "../../api/types";
import {
  SEAT_HIT_R,
  SEAT_R,
  SEAT_SQ,
  hallBounds,
  minorToMajor,
  priceTiers,
  sectorTitles,
  stageIndexes,
  tierColor,
} from "../../utils/hall";
import { formatPrice } from "../../utils/format";
import Icon from "../ui/Icon";
import styles from "./HallMap.module.css";

interface Props {
  layout: HallLayout;
  inventory: SeatInventory;
  selected: ReadonlySet<string>;
  /** Выбранные ценовые категории (в минимальных единицах); пусто = показывать все */
  filters: ReadonlySet<number>;
  /** Нажатие/выбор места: direct=false — схема слишком мелкая, место лишь показали (и приблизили) */
  onSeat: (seatId: string, direct: boolean) => void;
  /** Рекомендованные места: подсвечиваются кольцом; nonce меняется при каждом запросе — схема приближается к ним */
  recommended?: { ids: readonly string[]; nonce: number } | null;
}

interface View {
  k: number;
  x: number;
  y: number;
}

const MIN_K = 1;
const MAX_K = 8;
const TAP_SLOP_PX = 6; // сдвиг меньше этого — нажатие, больше — перемещение схемы
const MIN_HIT_PX = 18; // зона нажатия места на экране не меньше этого, иначе по нему легко промахнуться

const clampK = (k: number) => Math.min(MAX_K, Math.max(MIN_K, k));

/**
 * Интерактивная SVG-схема зала. Геометрию (места, столы, сектора, сцена, выход, препятствия) целиком
 * получает из layout: никакой сетки «по умолчанию» здесь нет, у каждого сеанса может быть своя схема.
 * Масштаб: пальцы (pinch), колесо, кнопки +/−/«весь зал» и переход к сектору; перемещение — перетаскиванием.
 */
export default function HallMap({ layout, inventory, selected, filters, onSeat, recommended }: Props) {
  const bounds = useMemo(() => hallBounds(layout), [layout]);
  const titles = useMemo(() => sectorTitles(layout), [layout]);
  const tiers = useMemo(() => priceTiers(inventory), [inventory]);
  const tierOf = useMemo(() => new Map(tiers.map((p, i) => [p, i])), [tiers]);
  const stageSet = useMemo(() => stageIndexes(layout), [layout]);

  const svgRef = useRef<SVGSVGElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [view, setViewState] = useState<View>({ k: 1, x: 0, y: 0 });
  const viewRef = useRef(view);
  const autoFocus = useRef(false);


  const clampView = useCallback(
    (v: View): View => {
      const k = clampK(v.k);
      const lox = (bounds.x + bounds.w) * (1 - k);
      const hix = bounds.x * (1 - k);
      const loy = (bounds.y + bounds.h) * (1 - k);
      const hiy = bounds.y * (1 - k);
      return { k, x: Math.min(hix, Math.max(lox, v.x)), y: Math.min(hiy, Math.max(loy, v.y)) };
    },
    [bounds],
  );
  const setView = useCallback(
    (v: View) => {
      const c = clampView(v);
      viewRef.current = c;
      setViewState(c);
    },
    [clampView],
  );

  // Новая схема (другой сеанс) — показываем зал целиком
  useEffect(() => setView({ k: 1, x: 0, y: 0 }), [layout, setView]);

  // «Лучшие места»: приближаемся к рекомендованным местам (выбор и резерв не выполняются)
  const recNonce = recommended?.nonce;
  useEffect(() => {
    autoFocus.current = false;
    if (!recommended || !recommended.ids.length) return;

    const box = boxRef.current;
    if (!box) return;

    const pts = layout.sectors
      .flatMap((sector) => sector.seats)
      .filter((seat) => recommended.ids.includes(seat.id))
      .map((seat) => seat.center);

    if (!pts.length) return;

    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);

    const bw = Math.max(...xs) - Math.min(...xs) + SEAT_HIT_R * 8;
    const bh = Math.max(...ys) - Math.min(...ys) + SEAT_HIT_R * 8;
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;

    autoFocus.current = true;

    const focus = () => {
      if (!autoFocus.current) return;

      const { width, height } = box.getBoundingClientRect();
      if (width <= 0 || height <= 0) return;

      const fit = Math.min(width / bounds.w, height / bounds.h);
      const target = 4 * (width / bounds.w) / fit;

      const k = clampK(Math.min(
        bounds.w / bw,
        bounds.h / bh,
        target,
        MAX_K
      ));

      setView({
        k,
        x: bounds.x + bounds.w / 2 - k * cx,
        y: bounds.y + bounds.h / 2 - k * cy,
      });
    };

    focus();

    const observer = new ResizeObserver(focus);
    observer.observe(box);

    return () => {
      observer.disconnect();
      autoFocus.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recNonce, layout, bounds, setView]);

  /** Экранные пиксели → единицы схемы (до масштабирования) */
  const toUnits = (cx: number, cy: number) => {
    const m = svgRef.current?.getScreenCTM();
    if (!m) return { x: 0, y: 0, pxPerUnit: 1 };
    const p = new DOMPoint(cx, cy).matrixTransform(m.inverse());
    return { x: p.x, y: p.y, pxPerUnit: m.a };
  };

  const zoomAt = (factor: number, ux: number, uy: number) => {
    autoFocus.current = false;
    const v = viewRef.current;
    const k = clampK(v.k * factor);
    const r = k / v.k;
    setView({ k, x: ux - (ux - v.x) * r, y: uy - (uy - v.y) * r });
  };

  const zoomButton = (factor: number) => zoomAt(factor, bounds.x + bounds.w / 2, bounds.y + bounds.h / 2);

  // ---------- жесты ----------
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ sx: 0, sy: 0, moved: false, pinched: false, seat: null as string | null, dist: 0, mx: 0, my: 0 });

  const onPointerDown = (e: React.PointerEvent) => {
    autoFocus.current = false;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (pointers.current.size === 1) {
      g.sx = e.clientX;
      g.sy = e.clientY;
      g.moved = false;
      g.pinched = false;
      g.seat = (e.target as Element).closest?.("[data-seat]")?.getAttribute("data-seat") ?? null;
    } else if (pointers.current.size === 2) {
      g.pinched = true;
      const [a, b] = [...pointers.current.values()];
      g.dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      g.mx = (a.x + b.x) / 2;
      g.my = (a.y + b.y) / 2;
    }
    try {
      boxRef.current?.setPointerCapture(e.pointerId);
    } catch {
      /* синтетические события в тестах */
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const u = toUnits(mx, my);
      zoomAt(dist / g.dist, u.x, u.y);
      const v = viewRef.current;
      setView({ ...v, x: v.x + (mx - g.mx) / u.pxPerUnit, y: v.y + (my - g.my) / u.pxPerUnit });
      g.dist = dist;
      g.mx = mx;
      g.my = my;
      return;
    }
    if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) > TAP_SLOP_PX) g.moved = true;
    if (g.moved) {
      const { pxPerUnit } = toUnits(e.clientX, e.clientY);
      const v = viewRef.current;
      setView({ ...v, x: v.x + (e.clientX - prev.x) / pxPerUnit, y: v.y + (e.clientY - prev.y) / pxPerUnit });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const g = gesture.current;
    const wasSingle = pointers.current.size === 1 && pointers.current.has(e.pointerId);
    pointers.current.delete(e.pointerId);
    if (e.type !== "pointerup" || !wasSingle || g.moved || g.pinched) return;
    if (!g.seat) return;
    const u = toUnits(e.clientX, e.clientY);
    const hitPx = 2 * SEAT_HIT_R * u.pxPerUnit * viewRef.current.k;
    if (hitPx >= MIN_HIT_PX) {
      onSeat(g.seat, true);
    } else {
      // Схема мелкая: сначала приближаем к месту, чтобы не промахнуться, и только следующим нажатием выбираем
      onSeat(g.seat, false);
      zoomAt(Math.max(1.6, (MIN_HIT_PX * 1.3) / hitPx), u.x, u.y);
    }
  };

  // Колесо мыши (для компьютера); слушатель не пассивный, чтобы страница не прокручивалась вместе со схемой
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const u = toUnits(e.clientX, e.clientY);
      zoomAt(Math.exp(-e.deltaY * 0.0015), u.x, u.y);
    };
    box.addEventListener("wheel", onWheel, { passive: false });
    return () => box.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bounds]);

  const money = (minor: number) => formatPrice(minorToMajor(minor));

  return (
    <div className={styles.wrap}>
      <div className={styles.frame} data-testid="hall-frame">
        <div className={styles.controls}>
          <button type="button" aria-label="Приблизить" onClick={() => zoomButton(1.6)} disabled={view.k >= MAX_K}>
            <Icon name="plus" size={16} />
          </button>
          <button type="button" aria-label="Весь зал" onClick={() => {
              autoFocus.current = false;
              setView({ k: 1, x: 0, y: 0 });
            }} disabled={view.k <= MIN_K && view.x === 0 && view.y === 0}>
            <Icon name="expand" size={16} />
          </button>
          <button type="button" aria-label="Отдалить" onClick={() => zoomButton(1 / 1.6)} disabled={view.k <= MIN_K}>
            <Icon name="minus" size={16} />
          </button>
        </div>

        <div
          ref={boxRef}
          className={styles.box}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <svg
            ref={svgRef}
            className={styles.svg}
            viewBox={`${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`}
            preserveAspectRatio="xMidYMid meet"
            role="group"
            aria-label="Схема зала"
            data-testid="hall-svg"
          >
            <g data-testid="hall-view" data-scale={view.k.toFixed(2)} transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
              {/* Фон секторов: скруглённые плашки из local_bounds + transform образца */}
              {layout.sectors.map((sector) =>
                sector.local_bounds ? (
                  <rect
                    key={`bg-${sector.id}`}
                    data-sector-bg={sector.id}
                    className={styles.sectorBg}
                    x={sector.local_bounds.x}
                    y={sector.local_bounds.y}
                    width={sector.local_bounds.width}
                    height={sector.local_bounds.height}
                    rx={Math.min(8, sector.local_bounds.height / 2)}
                    transform={
                      sector.transform
                        ? `translate(${sector.transform.x} ${sector.transform.y}) rotate(${sector.transform.rotation_deg})`
                        : undefined
                    }
                  />
                ) : null,
              )}

              {/* Препятствия, затем сцена: контуры сцены рисуем двумя проходами (обводка, затем заливка), чтобы «Т» была цельной */}
              {layout.obstacles.map((o, i) =>
                stageSet.has(i) ? null : (
                  <polygon key={i} data-obstacle={i} className={styles.obstacle} points={o.polygon.map((p) => p.join(",")).join(" ")} />
                ),
              )}
              <g data-stage-shape="true">
                {layout.obstacles.map((o, i) =>
                  stageSet.has(i) ? <polygon key={`s${i}`} data-obstacle={i} data-stage="true" className={styles.stageStroke} points={o.polygon.map((p) => p.join(",")).join(" ")} /> : null,
                )}
                {layout.obstacles.map((o, i) =>
                  stageSet.has(i) ? <polygon key={`f${i}`} data-stage-fill={i} className={styles.stageFill} points={o.polygon.map((p) => p.join(",")).join(" ")} /> : null,
                )}
              </g>
              <text className={styles.stageLabel} x={layout.stage.label_position[0]} y={layout.stage.label_position[1]} textAnchor="middle" dominantBaseline="central" data-label="stage">
                {layout.stage.label_ru}
              </text>
              {layout.exit && (
                <text className={styles.exitLabel} x={layout.exit.label_position[0]} y={layout.exit.label_position[1]} textAnchor="middle" dominantBaseline="central" data-label="exit">
                  {layout.exit.label_ru}
                </text>
              )}

              {layout.sectors.map((sector) => {
                const square = sector.kind === "rows"; // обычные ряды — квадратные маркеры, места у столов — круглые
                return (
                  <g key={sector.id} data-sector-group={sector.id}>
                    {sector.tables.map((t) => (
                      <g key={t.id} data-table={t.id}>
                        <ellipse className={styles.table} cx={t.center[0]} cy={t.center[1]} rx={t.radius_x} ry={t.radius_y} />
                        {t.label && (
                          <text className={styles.tableLabel} x={t.center[0]} y={t.center[1]} textAnchor="middle" dominantBaseline="central">
                            {t.label}
                          </text>
                        )}
                      </g>
                    ))}
                    {sector.seats.map((seat) => {
                      const inv = inventory.seats[seat.id];
                      const free = inv?.status === "free";
                      const isSel = selected.has(seat.id);
                      const price = inv?.price_minor ?? 0;
                      const dim = free && !isSel && filters.size > 0 && !filters.has(price);
                      const state = isSel ? "selected" : !free ? "taken" : dim ? "dimmed" : "free";
                      const color = tierColor(layout, price, tierOf.get(price) ?? 0);
                      const stateText = isSel ? "выбрано" : free ? "свободно" : "занято";
                      const [cx, cy] = seat.center;
                      // Размеры маркеров: свободное — залитое, выбранное — крупнее и с контрастным кольцом, занятое — маленькое и приглушённое
                      const k = state === "selected" ? 1.35 : state === "taken" ? 0.5 : 1;
                      return (
                        <g key={seat.id}>
                          {square ? (
                            <rect
                              className={styles.mark}
                              data-state={state}
                              x={cx - (SEAT_SQ * k) / 2}
                              y={cy - (SEAT_SQ * k) / 2}
                              width={SEAT_SQ * k}
                              height={SEAT_SQ * k}
                              rx={2}
                              fill={state === "taken" ? undefined : color}
                            />
                          ) : (
                            <circle className={styles.mark} data-state={state} cx={cx} cy={cy} r={SEAT_R * k} fill={state === "taken" ? undefined : color} />
                          )}
                          {recommended?.ids.includes(seat.id) && !isSel && free && (
                            <circle className={styles.rec} data-recommended={seat.id} cx={cx} cy={cy} r={SEAT_HIT_R * 0.78} />
                          )}
                          <circle
                            className={styles.hit}
                            data-seat={seat.id}
                            data-state={state}
                            data-price={price}
                            data-shape={square ? "square" : "circle"}
                            cx={cx}
                            cy={cy}
                            r={SEAT_HIT_R}
                            role="button"
                            tabIndex={0}
                            aria-pressed={free || isSel ? isSel : undefined}
                            aria-disabled={!free && !isSel ? true : undefined}
                            aria-label={`${titles[sector.id]}${seat.label ? `, ${seat.label}` : ""}, ${money(price)}, ${stateText}`}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                onSeat(seat.id, true);
                              }
                            }}
                          />
                        </g>
                      );
                    })}
                  </g>
                );
              })}
            </g>
          </svg>
        </div>
      </div>
    </div>
  );
}
