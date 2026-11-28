// Демонстрационная схема зала. ПОЛНОСТЬЮ синтетическая, живёт только во фронтенде:
// не связана с API мест, не бронирует места и не отражает реальный зал.
// Занятость — детерминированная (по id сеанса), чтобы при перезагрузке схема не «прыгала».
import type { Performance } from "../api/types";

export type SeatCategoryId = "parter" | "amphitheater" | "balcony";

export interface SeatCategory {
  id: SeatCategoryId;
  name: string;
  rows: string;
  price: number;
}

export interface Seat {
  id: string; // "3-5" = ряд 3, место 5
  row: number;
  number: number;
  category: SeatCategoryId;
  price: number;
  available: boolean;
}

export const SEAT_ROWS = 8;
export const SEATS_PER_ROW = 8;

/** 3 ценовые категории от min/max сеанса (если цена одна — все места по ней) */
export function seatCategories(p: Pick<Performance, "min_price" | "max_price">): SeatCategory[] {
  const min = p.min_price ?? p.max_price ?? 0;
  const max = p.max_price ?? min;
  const mid = Math.round((min + max) / 2 / 100) * 100;
  return [
    { id: "parter", name: "Партер", rows: "ряды 1–3", price: max },
    { id: "amphitheater", name: "Амфитеатр", rows: "ряды 4–6", price: min === max ? max : mid },
    { id: "balcony", name: "Балкон", rows: "ряды 7–8", price: min },
  ];
}

// Небольшой детерминированный генератор (mulberry32)
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildSeatMap(p: Pick<Performance, "id" | "min_price" | "max_price">): Seat[][] {
  const cats = seatCategories(p);
  const rand = rng(p.id * 7919 + 13);
  const rows: Seat[][] = [];
  for (let r = 1; r <= SEAT_ROWS; r++) {
    const cat = cats[r <= 3 ? 0 : r <= 6 ? 1 : 2];
    const row: Seat[] = [];
    for (let n = 1; n <= SEATS_PER_ROW; n++) {
      row.push({ id: `${r}-${n}`, row: r, number: n, category: cat.id, price: cat.price, available: rand() > 0.28 });
    }
    rows.push(row);
  }
  return rows;
}

/** Разбор ?seats=1-2,1-3: оставляем только существующие свободные места, не больше max */
export function parseSeatIds(raw: string | null, map: Seat[][], max: number): Seat[] {
  if (!raw) return [];
  const all = new Map(map.flat().map((s) => [s.id, s]));
  const out: Seat[] = [];
  for (const id of raw.split(",")) {
    const seat = all.get(id);
    if (seat && seat.available && !out.includes(seat)) out.push(seat);
  }
  return out.slice(0, max);
}

export const sortSeats = (seats: Seat[]) => [...seats].sort((a, b) => a.row - b.row || a.number - b.number);
export const seatLabel = (s: Seat) => `ряд ${s.row}, место ${s.number}`;
