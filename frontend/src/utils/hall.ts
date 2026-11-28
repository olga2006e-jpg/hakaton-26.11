// Расчёты по схеме зала: границы, ценовые категории, разбор секторов. Без привязки к конкретному залу:
// схему (HallLayout) и места (SeatInventory) для каждого сеанса присылает backend.
import type { HallLayout, HallSector, HallSeat, Point, SeatInventory } from "../api/types";

export const SEAT_R = 4.6; // радиус круглого маркера места (места у столов), единицы схемы; стол — радиус 8, места стоят в ~13 от его центра
export const SEAT_SQ = 10.5; // сторона квадратного маркера (обычные ряды, шаг между местами 21)
export const SEAT_HIT_R = 10; // радиус зоны нажатия (соседние места стоят в ≥ 21 единице друг от друга)

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const PAD = 14;

function extend(r: { x0: number; y0: number; x1: number; y1: number }, x: number, y: number, rx = 0, ry = rx) {
  r.x0 = Math.min(r.x0, x - rx);
  r.y0 = Math.min(r.y0, y - ry);
  r.x1 = Math.max(r.x1, x + rx);
  r.y1 = Math.max(r.y1, y + ry);
}

/** Углы фона сектора в координатах схемы (local_bounds после transform: поворот, затем сдвиг) */
export function sectorBackgroundCorners(sector: HallSector): Point[] {
  const b = sector.local_bounds;
  if (!b) return [];
  const t = sector.transform ?? { x: 0, y: 0, rotation_deg: 0 };
  const a = (t.rotation_deg * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return ([[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]] as Point[]).map(
    ([x, y]) => [x * cos - y * sin + t.x, x * sin + y * cos + t.y] as Point,
  );
}

/** Прямоугольник, в который помещается весь зал: места, столы, сцена, препятствия и подписи */
export function hallBounds(layout: HallLayout): Rect {
  const r = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const s of layout.sectors) {
    for (const seat of s.seats) extend(r, seat.center[0], seat.center[1], SEAT_HIT_R);
    for (const t of s.tables) extend(r, t.center[0], t.center[1], t.radius_x, t.radius_y);
    for (const [x, y] of sectorBackgroundCorners(s)) extend(r, x, y);
  }
  for (const o of layout.obstacles) for (const [x, y] of o.polygon) extend(r, x, y);
  extend(r, layout.stage.label_position[0], layout.stage.label_position[1], 30, 10);
  if (layout.exit) extend(r, layout.exit.label_position[0], layout.exit.label_position[1], 24, 10);
  if (!isFinite(r.x0)) return { x: 0, y: 0, w: 100, h: 100 };
  return { x: r.x0 - PAD, y: r.y0 - PAD, w: r.x1 - r.x0 + PAD * 2, h: r.y1 - r.y0 + PAD * 2 };
}

/** Рамка сектора (для приближения к нему) */
export function sectorBounds(sector: HallSector): Rect {
  const r = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const seat of sector.seats) extend(r, seat.center[0], seat.center[1], SEAT_HIT_R);
  for (const t of sector.tables) extend(r, t.center[0], t.center[1], t.radius_x, t.radius_y);
  return { x: r.x0 - 8, y: r.y0 - 8, w: r.x1 - r.x0 + 16, h: r.y1 - r.y0 + 16 };
}

function inPolygon(p: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const polyBox = (poly: Point[]) => ({
  x0: Math.min(...poly.map((p) => p[0])),
  x1: Math.max(...poly.map((p) => p[0])),
  y0: Math.min(...poly.map((p) => p[1])),
  y1: Math.max(...poly.map((p) => p[1])),
});
const boxesTouch = (a: ReturnType<typeof polyBox>, b: ReturnType<typeof polyBox>) =>
  a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;

/**
 * Какие контуры образуют сцену: тот, внутри которого стоит подпись сцены, и все контуры, примыкающие к нему
 * (прямо или через цепочку). У образца это две смежные плашки — широкая «перекладина» и «ножка» — вместе буква «Т».
 * Остальные контуры считаются обычными препятствиями.
 */
export function stageIndexes(layout: HallLayout): Set<number> {
  const first = layout.obstacles.findIndex((o) => inPolygon(layout.stage.label_position, o.polygon));
  const result = new Set<number>();
  if (first < 0) return result;
  result.add(first);
  const boxes = layout.obstacles.map((o) => polyBox(o.polygon));
  let grew = true;
  while (grew) {
    grew = false;
    boxes.forEach((b, i) => {
      if (!result.has(i) && [...result].some((j) => boxesTouch(boxes[j], b))) {
        result.add(i);
        grew = true;
      }
    });
  }
  return result;
}

/** Названия секторов могут повторяться (например, два «Второй ряд (правая)»): различаем порядковым номером */
export function sectorTitles(layout: HallLayout): Record<string, string> {
  const total: Record<string, number> = {};
  for (const s of layout.sectors) total[s.label_ru] = (total[s.label_ru] ?? 0) + 1;
  const seen: Record<string, number> = {};
  const out: Record<string, string> = {};
  for (const s of layout.sectors) {
    seen[s.label_ru] = (seen[s.label_ru] ?? 0) + 1;
    out[s.id] = total[s.label_ru] > 1 ? `${s.label_ru} · ${seen[s.label_ru]}` : s.label_ru;
  }
  return out;
}

export interface SeatRef {
  seat: HallSeat;
  sector: HallSector;
}

export function indexSeats(layout: HallLayout): Map<string, SeatRef> {
  const m = new Map<string, SeatRef>();
  for (const sector of layout.sectors) for (const seat of sector.seats) m.set(seat.id, { seat, sector });
  return m;
}

/** Ценовые категории зала: уникальные цены по возрастанию (в минимальных единицах) */
export function priceTiers(inv: SeatInventory): number[] {
  return [...new Set(Object.values(inv.seats).map((s) => s.price_minor))].sort((a, b) => a - b);
}

/** Свободно ли место для выбора (удерживаемые другими покупателями места считаются занятыми) */
export const isFree = (inv: SeatInventory, id: string) => inv.seats[id]?.status === "free";

export const minorToMajor = (minor: number) => minor / 100;

/** Запасная палитра ценовых категорий (по возрастанию цены). Если backend присылает price_tier_colors — берутся они. */
export const FALLBACK_TIER_COLORS = ["#3f7fb0", "#2f9a8a", "#b8861b", "#d0602a", "#ad283c"];
const HEX = /^#[0-9a-f]{6}$/i;

/** Цвет категории: из данных (если корректный #RRGGBB), иначе запасной по порядку цены */
export function tierColor(layout: HallLayout, price: number, tierIndex: number): string {
  const fromData = layout.price_tier_colors?.[String(price)];
  return fromData && HEX.test(fromData) ? fromData : FALLBACK_TIER_COLORS[tierIndex % FALLBACK_TIER_COLORS.length];
}
