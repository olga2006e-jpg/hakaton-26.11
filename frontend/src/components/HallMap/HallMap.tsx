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

/** Реальный размер области схемы на экране, px */
interface Size {
  w: number;
  h: number;
}

interface View {
  k: number;
  x: number;
  y: number;
}

const MIN_K = 1;
const MAX_K = 8;
const REC_MAX_K = 3; // потолок автоприближения: одно место не должно давать чрезмерного увеличения
const CONTROLS_STRIP_PX = 44; // справа внутри схемы — столбец кнопок масштаба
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
  const frameRef = useRef<HTMLDivElement>(null);
  const [view, setViewState] = useState<View>({ k: 1, x: 0, y: 0 });
  const viewRef = useRef(view);
  // Реальный размер рамки (меняется при открытии панели «Лучшие места», смене высоты окна Telegram, повороте)
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  const sizeRef = useRef(size);
  sizeRef.current = size;
  // true — камеру двигал сам зритель (жест, колесо, кнопки): автоматическая подгонка под рекомендацию её больше не трогает
  const manual = useRef(false);

  /**
   * Видимая область в единицах схемы. SVG вписывает схему через meet: масштаб s0 = min(W/bw, H/bh), лишнее место — поля по краям,
   * поэтому видимая область шире/выше границ схемы, а её центр совпадает с центром схемы.
   */
  const visible = useCallback(() => {
    const { w, h } = sizeRef.current;
    const s0 = w > 0 && h > 0 ? Math.min(w / bounds.w, h / bounds.h) : 0;
    const vw = s0 ? w / s0 : bounds.w;
    const vh = s0 ? h / s0 : bounds.h;
    return { vw, vh, vx: bounds.x + bounds.w / 2 - vw / 2, vy: bounds.y + bounds.h / 2 - vh / 2 };
  }, [bounds]);

  /** Схема не уходит за рамку: если она меньше окна по оси — стоит по центру, если больше — края не отрываются от краёв окна */
  const clampView = useCallback(
    (v: View): View => {
      const k = clampK(v.k);
      const { vw, vh, vx, vy } = visible();
      const axis = (b0: number, bl: number, v0: number, vl: number, cur: number) => {
        if (k * bl <= vl) return (b0 + bl / 2) * (1 - k); // по центру (центр области = центр схемы)
        const lo = v0 + vl - k * (b0 + bl);
        const hi = v0 - k * b0;
        return Math.min(hi, Math.max(lo, cur));
      };
      return { k, x: axis(bounds.x, bounds.w, vx, vw, v.x), y: axis(bounds.y, bounds.h, vy, vh, v.y) };
    },
    [bounds, visible],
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
  useEffect(() => {
    manual.current = false;
    setView({ k: 1, x: 0, y: 0 });
  }, [layout, setView]);

  // Размер рамки: следим за реальной областью схемы
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const read = () => setSize((cur) => (Math.abs(cur.w - el.clientWidth) < 0.5 && Math.abs(cur.h - el.clientHeight) < 0.5 ? cur : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // «Лучшие места»: приближаемся к рекомендованным местам (выбор и резерв не выполняются).
  // Масштаб считается по РЕАЛЬНОЙ видимой области (после открытия панели рамка уже другого размера) и пересчитывается при смене размера,
  // пока зритель сам не двигал схему. Новая рекомендация (nonce) снова отдаёт камеру автоматике.
  const recNonce = recommended?.nonce;
  const recIds = recommended?.ids;
  useEffect(() => {
    if (recNonce !== undefined) manual.current = false;
  }, [recNonce]);
  useEffect(() => {
    if (!recIds || recIds.length === 0 || manual.current || size.w === 0) return;
    const set = new Set(recIds);
    const pts = layout.sectors.flatMap((s) => s.seats).filter((s) => set.has(s.id)).map((s) => s.center);
    if (pts.length === 0) return;
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    // Камера считается в пикселях по ФАКТИЧЕСКОМУ размеру рамки (после перестройки экрана): s0 — масштаб «зал целиком»,
    // справа резервируется полоса под кнопки масштаба, чтобы они не закрывали места.
    const { w: W, h: H } = sizeRef.current;
    const s0 = Math.min(W / bounds.w, H / bounds.h);
    const usableW = Math.max(40, W - CONTROLS_STRIP_PX);
    // вокруг мест оставляем поле (~4 шага между местами с каждой стороны) — видно, где они находятся в зале
    const bw = Math.max(...xs) - Math.min(...xs) + SEAT_HIT_R * 8;
    const bh = Math.max(...ys) - Math.min(...ys) + SEAT_HIT_R * 8;
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const k = clampK(Math.min(usableW / (s0 * bw), H / (s0 * bh), REC_MAX_K));
    // центр рекомендации — в центре свободной области (без полосы кнопок): px = s0·(k·cx + x − bcx) + W/2 = (W − полоса)/2
    const bcx = bounds.x + bounds.w / 2;
    const bcy = bounds.y + bounds.h / 2;
    setView({ k, x: bcx - k * cx - CONTROLS_STRIP_PX / 2 / s0, y: bcy - k * cy });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recNonce, size.w, size.h]);

  // Размер рамки изменился, а камеру двигал зритель: только возвращаем схему в допустимые границы
  useEffect(() => {
    if (size.w === 0) return;
    const v = viewRef.current;
    if (manual.current || !recIds || recIds.length === 0) setView(v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.w, size.h]);

  /** Экранные пиксели → единицы схемы (до масштабирования) */
  const toUnits = (cx: number, cy: number) => {
    const m = svgRef.current?.getScreenCTM();
    if (!m) return { x: 0, y: 0, pxPerUnit: 1 };
    const p = new DOMPoint(cx, cy).matrixTransform(m.inverse());
    return { x: p.x, y: p.y, pxPerUnit: m.a };
  };

  const zoomAt = (factor: number, ux: number, uy: number) => {
    manual.current = true; // камеру ведёт зритель
    const v = viewRef.current;
    const k = clampK(v.k * factor);
    const r = k / v.k;
    setView({ k, x: ux - (ux - v.x) * r, y: uy - (uy - v.y) * r });
  };

  /** «Весь зал»: полный вид; дальше камера принадлежит зрителю, автоподгонка под рекомендацию её не вернёт */
  const resetView = () => {
    manual.current = true;
    setView({ k: 1, x: 0, y: 0 });
  };

  const zoomButton = (factor: number) => zoomAt(factor, bounds.x + bounds.w / 2, bounds.y + bounds.h / 2);

  // ---------- жесты ----------
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ sx: 0, sy: 0, moved: false, pinched: false, seat: null as string | null, dist: 0, mx: 0, my: 0 });

  const onPointerDown = (e: React.PointerEvent) => {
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
      manual.current = true;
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

  const controls = (
      <div className={styles.controls}>
        <button type="button" aria-label="Приблизить" onClick={() => zoomButton(1.6)} disabled={view.k >= MAX_K}>
          <Icon name="plus" size={16} />
        </button>
        <button type="button" aria-label="Весь зал" onClick={resetView} disabled={view.k <= MIN_K && view.x === 0 && view.y === 0}>
          <Icon name="expand" size={16} />
        </button>
        <button type="button" aria-label="Отдалить" onClick={() => zoomButton(1 / 1.6)} disabled={view.k <= MIN_K}>
          <Icon name="minus" size={16} />
        </button>
      </div>
  );

  return (
    <div className={styles.wrap}>
      <div ref={frameRef} className={styles.frame} data-testid="hall-frame">
        {controls}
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
