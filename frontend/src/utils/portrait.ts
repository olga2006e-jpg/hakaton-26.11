import { useEffect, useState } from "react";
import type { Show } from "../api/types";
import { resolvePosterUrl } from "./posters";

/** Размеры картинок, уже измеренные в этом сеансе (url → w/h, 0 = не открылась). Ограничено, чтобы не копить память. */
const known = new Map<string, number>();
const MAX_KNOWN = 200;

function probe(url: string): Promise<number> {
  const hit = known.get(url);
  if (hit !== undefined) return Promise.resolve(hit);
  return new Promise((resolve) => {
    const img = new Image();
    const done = (r: number) => {
      if (known.size >= MAX_KNOWN) known.delete(known.keys().next().value as string);
      known.set(url, r);
      resolve(r);
    };
    img.onload = () => done(img.naturalWidth > 0 && img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 0);
    img.onerror = () => done(0);
    img.src = url;
  });
}

const PORTRAIT_MAX = 0.9; // w/h ≤ 0.9 — считаем вертикальным
const MIN_RATIO = 0.62; // слишком вытянутые слегка обрезаем по бокам: иначе постер заметно выше текстовой колонки
const MAX_RATIO = 0.8;

/** Рамка карточки: вертикальные картинки сохраняют свои пропорции (в пределах афишных), остальным — запасная рамка 3:4 */
export const FALLBACK_RATIO = "3 / 4";
export const frameRatio = (r: number) => `${Math.min(MAX_RATIO, Math.max(MIN_RATIO, r))} / 1`;

/**
 * Выбирает для карточки вертикальный ресурс: сначала официальная афиша (poster_url), затем фото из галереи.
 * Нашли вертикальный — берём его в родных пропорциях. Нет вертикального — афиша (или первое фото) в рамке 3:4 с центрированием,
 * без растягивания. Пока идёт проверка, показывается афиша в рамке 3:4.
 */
export function usePortraitAsset(show: Pick<Show, "poster_url" | "gallery">): { src: string; ratio: string; portrait: boolean } {
  const candidates = [show.poster_url, ...(show.gallery ?? [])].map((u) => (u ?? "").trim()).filter(Boolean).slice(0, 3);
  const key = candidates.join("|");
  const first = candidates[0] ?? "";
  const [res, setRes] = useState<{ src: string; ratio: string; portrait: boolean }>({ src: first, ratio: FALLBACK_RATIO, portrait: false });

  useEffect(() => {
    let alive = true;
    setRes({ src: first, ratio: FALLBACK_RATIO, portrait: false });
    (async () => {
      for (const c of key ? key.split("|") : []) {
        const r = await probe(resolvePosterUrl(c));
        if (!alive) return;
        if (r > 0 && r <= PORTRAIT_MAX) {
          setRes({ src: c, ratio: frameRatio(r), portrait: true });
          return;
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [key, first]);
  return res;
}
