// ТОЛЬКО ДЛЯ РАЗРАБОТКИ. Подгружается динамически при VITE_DEV_HALL_FIXTURE=true в `vite dev`;
// в сборке для продакшена эта ветка вырезается (проверяется в отчёте о тестах).
// Данные — статический справочный файл геометрии: у мест нет официальных идентификаторов, цены и занятость
// не являются живыми данными, продавать по ним билеты нельзя.
import type { HallLayout, SeatInventory } from "../api/types";
import reference from "./hall-reference.json";

interface RefSeat {
  id: string;
  center: [number, number];
  reference_price_rub: number;
  reference_unavailable: boolean;
}

export function fixtureLayout(): HallLayout {
  return {
    schema_version: 1,
    stage: reference.stage as HallLayout["stage"],
    exit: reference.exit as HallLayout["exit"],
    obstacles: reference.obstacles as HallLayout["obstacles"],
    sectors: reference.sectors.map((s) => ({
      id: s.id,
      label_ru: s.label_ru,
      kind: s.kind,
      tables: s.tables as HallLayout["sectors"][number]["tables"],
      seats: (s.seats as RefSeat[]).map((x) => ({ id: x.id, center: x.center })), // без цен и занятости: это не геометрия
      transform: s.transform as HallLayout["sectors"][number]["transform"],
      local_bounds: s.local_bounds as HallLayout["sectors"][number]["local_bounds"],
    })),
  };
}

export function fixtureInventory(): SeatInventory {
  const seats: SeatInventory["seats"] = {};
  for (const s of reference.sectors) {
    for (const x of s.seats as RefSeat[]) {
      seats[x.id] = { status: x.reference_unavailable ? "taken" : "free", price_minor: x.reference_price_rub * 100 };
    }
  }
  return { source: "fixture", currency: "RUB", seats };
}
