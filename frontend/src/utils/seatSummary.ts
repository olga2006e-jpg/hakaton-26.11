import type { SeatRef } from "./hall";

const ORDINALS: Record<string, number> = {
  первый: 1, второй: 2, третий: 3, четвертый: 4, четвёртый: 4, пятый: 5, шестой: 6, седьмой: 7, восьмой: 8, девятый: 9, десятый: 10,
};
const SIDES: Record<string, string> = { левая: "лев.", левый: "лев.", правая: "прав.", правый: "прав.", центр: "центр", центральная: "центр.", центральный: "центр." };

/** «Первый ряд (левая)» → «1 ряд (лев.)»; названия другого вида показываем как есть */
export function shortRowLabel(labelRu: string): string {
  const m = /^(\S+)\s+ряд(?:\s*\((.+)\))?$/i.exec(labelRu.trim());
  if (!m) return labelRu.trim();
  const n = ORDINALS[m[1].toLowerCase()];
  if (!n) return labelRu.trim();
  const side = m[2] ? SIDES[m[2].trim().toLowerCase()] ?? m[2].trim() : "";
  return side ? `${n} ряд (${side})` : `${n} ряд`;
}

const seatNo = (label?: string | null) => (label ?? "").replace(/^\s*(место|м\.?)\s*/i, "").trim();

/**
 * Краткая сводка выбранных мест для одной строки:
 *  • одно место → «1 ряд (лев.)»
 *  • несколько мест в одном ряду → только ряд, без номеров мест
 *  • места в разных рядах → ряды и номера мест: «1 ряд (лев.) м.3 · 2 ряд (прав.) м.1,2»
 * Цены и статус «выбрано» здесь не повторяются. Полный список мест — в раскрывающейся части.
 */
export function summarizeSeats(refs: readonly SeatRef[]): string {
  if (refs.length === 0) return "";
  const groups = new Map<string, string[]>();
  for (const r of refs) {
    const row = shortRowLabel(r.sector.label_ru);
    const list = groups.get(row) ?? [];
    const no = seatNo(r.seat.label);
    if (no) list.push(no);
    groups.set(row, list);
  }
  if (groups.size === 1) return [...groups.keys()][0];
  return [...groups.entries()].map(([row, nos]) => (nos.length ? `${row} м.${nos.join(",")}` : row)).join(" · ");
}
