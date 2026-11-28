// Детерминированный подбор «лучших мест». Без ИИ и внешних сервисов: только геометрия схемы и актуальная доступность.
// Это эвристика «ближе к сцене и к центральной оси», а не оценка обзорности: у зала нет проверенных данных о видимости
// (колонны, угол обзора, высота рядов), поэтому интерфейс ничего не обещает про качество вида.
import type { HallLayout, Point, SeatInventory } from "../api/types";
import { indexSeats, isFree, stageIndexes, type SeatRef } from "./hall";

export interface BestSeatsResult {
  seatIds: string[];
  /** Все места подряд в одном ряду / у одного стола, без разрывов (для одного билета всегда true) */
  together: boolean;
}

const W_DISTANCE = 0.6; // вес расстояния до сцены
const W_CENTER = 0.4; // вес отклонения от центральной оси

/** Центр сцены: центр рамки контуров «сцены», иначе позиция подписи */
export function stageCenter(layout: HallLayout): Point {
  const idx = stageIndexes(layout);
  const pts = layout.obstacles.filter((_, i) => idx.has(i)).flatMap((o) => o.polygon);
  if (pts.length === 0) return layout.stage.label_position;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

interface Cand {
  id: string;
  x: number;
  y: number;
  score: number; // меньше — лучше
  ref: SeatRef;
}

/**
 * @param count сколько мест нужно (1…6)
 * @param allowedPrices если не пусто — только эти ценовые категории (price_minor)
 */
export function recommendSeats(
  layout: HallLayout,
  inventory: SeatInventory,
  count: number,
  allowedPrices: ReadonlySet<number> = new Set(),
): BestSeatsResult | null {
  const n = Math.max(1, Math.floor(count));
  const [sx, sy] = stageCenter(layout);
  const index = indexSeats(layout);

  const cands: Cand[] = [];
  for (const [id, ref] of index) {
    if (!isFree(inventory, id)) continue; // занятые и удерживаемые места не рекомендуем никогда
    const price = inventory.seats[id].price_minor;
    if (allowedPrices.size > 0 && !allowedPrices.has(price)) continue;
    cands.push({ id, x: ref.seat.center[0], y: ref.seat.center[1], score: 0, ref });
  }
  if (cands.length < n) return null;

  const dist = (c: Cand) => Math.hypot(c.x - sx, c.y - sy);
  const dMax = Math.max(...cands.map(dist), 1);
  const lMax = Math.max(...cands.map((c) => Math.abs(c.x - sx)), 1);
  for (const c of cands) c.score = W_DISTANCE * (dist(c) / dMax) + W_CENTER * (Math.abs(c.x - sx) / lMax);
  const byScore = (a: Cand, b: Cand) => a.score - b.score || a.id.localeCompare(b.id);

  if (n === 1) return { seatIds: [[...cands].sort(byScore)[0].id], together: true };

  // Группы подряд: места одного сектора, лежащие в одном «ряду» (близкие y; у столов — рядом) и соседние по x без разрывов
  const best = bestRun(cands, n);
  if (best) return { seatIds: best.map((c) => c.id), together: true };

  // Подряд не набралось: берём ближайшую компактную группу внутри одного сектора, честно помечая together=false
  const bySector = new Map<string, Cand[]>();
  for (const c of cands) bySector.set(c.ref.sector.id, [...(bySector.get(c.ref.sector.id) ?? []), c]);
  let bestGroup: { list: Cand[]; cost: number } | null = null;
  for (const list of [...bySector.values()].sort((a, b) => a[0].ref.sector.id.localeCompare(b[0].ref.sector.id))) {
    if (list.length < n) continue;
    for (const seed of list) {
      const group = [...list].sort((a, b) => Math.hypot(a.x - seed.x, a.y - seed.y) - Math.hypot(b.x - seed.x, b.y - seed.y) || a.id.localeCompare(b.id)).slice(0, n);
      const cost = group.reduce((s, c) => s + c.score, 0) / n + 0.5 * Math.max(...group.map((c) => Math.hypot(c.x - seed.x, c.y - seed.y))) / dMax;
      if (!bestGroup || cost < bestGroup.cost - 1e-9) bestGroup = { list: group, cost };
    }
  }
  if (bestGroup) return { seatIds: bestGroup.list.map((c) => c.id), together: false };
  return { seatIds: [...cands].sort(byScore).slice(0, n).map((c) => c.id), together: false };
}

function bestRun(cands: Cand[], n: number): Cand[] | null {
  // Все свободные места сектора по рядам: ключ — сектор + округлённая координата ряда
  const rows = new Map<string, Cand[]>();
  for (const c of cands) {
    const key = `${c.ref.sector.id}|${Math.round(c.y / 6)}`;
    rows.set(key, [...(rows.get(key) ?? []), c]);
  }
  let best: { run: Cand[]; cost: number } | null = null;
  for (const [, row] of [...rows.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const sorted = [...row].sort((a, b) => a.x - b.x || a.id.localeCompare(b.id));
    // шаг между соседними местами ряда = минимальное положительное расстояние по x среди всех мест сектора ряда
    const all = cands.filter((c) => c.ref.sector.id === sorted[0].ref.sector.id && Math.abs(c.y - sorted[0].y) < 6).sort((a, b) => a.x - b.x);
    const gaps = all.slice(1).map((c, i) => c.x - all[i].x).filter((g) => g > 0.5);
    const step = gaps.length ? Math.min(...gaps) : 21;
    for (let i = 0; i + n <= sorted.length; i++) {
      const run = sorted.slice(i, i + n);
      let ok = true;
      for (let j = 1; j < run.length; j++) if (run[j].x - run[j - 1].x > step * 1.6) ok = false;
      if (!ok) continue;
      const cost = run.reduce((s, c) => s + c.score, 0) / n;
      if (!best || cost < best.cost - 1e-9) best = { run, cost };
    }
  }
  return best ? best.run : null;
}
