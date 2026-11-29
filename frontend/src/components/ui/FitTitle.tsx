import { useLayoutEffect, useRef, type ElementType } from "react";

interface Props {
  as?: ElementType;
  className?: string;
  /** Желаемый размер шрифта, px */
  max: number;
  /** Вся строка в одну линию без переноса: размер подбирается под доступную ширину (до `min`) */
  oneLine?: boolean;
  /** Нижняя граница, px: ниже не уменьшаем (дальше слово перенесётся, но только если иначе никак) */
  min?: number;
  children: string;
}

/** Нижний предел автоподбора для заголовков с переносом по словам: читаемость важнее размера, но слово никогда не режется */
const WRAP_FLOOR_PX = 6;

/**
 * Заголовок Onder: переносится только МЕЖДУ словами, слова не режутся, не переносятся по слогам и не сжимаются.
 *
 * Алгоритм без состояния (каждый заголовок считает только сам себя, ничего не запоминается между экранами и пересчётами):
 *   1. всегда начинаем с задуманного максимума `max`;
 *   2. ждём загрузки настоящего шрифта (document.fonts.load) — до этого метрики запасного шрифта не используем;
 *   3. по реальной вёрстке (Range по словам, с учётом text-transform) берём ширину самого длинного СЛОВА при `max`;
 *   4. ширина слова пропорциональна размеру, поэтому размер = max × доступная ширина / ширина слова, но не больше max.
 *      Если слово помещается при max — размер остаётся max, ничего не уменьшается;
 *   5. результат проверяем в той же вёрстке и при необходимости уточняем (несколько шагов, без колебаний);
 *   6. пересчёт — при смене текста, ширины контейнера (ResizeObserver, поворот, смена высоты/ширины окна Telegram) и загрузке шрифтов.
 * Размер записывается прямо в style, а не в состояние React: повторный пересчёт всегда стартует с max, а не с прежнего (уменьшенного) значения.
 * В режиме oneLine (шапка выбора мест) — вся строка в одну линию с многоточием; min > max — фиксированный размер.
 */
export default function FitTitle({ as: Tag = "h1", className, max, min = 11, oneLine = false, children }: Props) {
  const ref = useRef<HTMLElement>(null);
  const fixed = !oneLine && min > max ? min : null;
  const floor = oneLine ? min : WRAP_FLOOR_PX;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const tn = [...el.childNodes].find((n) => n.nodeType === 3);
    let alive = true;
    const set = (px: number) => {
      el.style.fontSize = `${px}px`;
    };
    /** Ширина самого длинного слова (или всей строки в oneLine) при текущем размере, по реальной вёрстке */
    const widest = () => {
      if (!tn) return 0;
      const txt = tn.textContent ?? "";
      const rg = document.createRange();
      let w = 0;
      if (oneLine) {
        rg.selectNodeContents(tn);
        return rg.getBoundingClientRect().width;
      }
      for (const m of txt.matchAll(/\S+/g)) {
        rg.setStart(tn, m.index ?? 0);
        rg.setEnd(tn, (m.index ?? 0) + m[0].length);
        for (const r of rg.getClientRects()) w = Math.max(w, r.width);
      }
      return w;
    };
    const fit = () => {
      if (!alive) return;
      if (fixed !== null) return set(fixed);
      const cs = getComputedStyle(el);
      const avail = el.clientWidth - parseFloat(cs.paddingLeft || "0") - parseFloat(cs.paddingRight || "0");
      if (avail <= 0) return; // контейнер ещё не размещён (скрыт) — ResizeObserver вызовет пересчёт
      const top = oneLine ? Math.max(max, min) : max;
      set(top); // всегда с максимума
      let w = widest();
      if (w <= 0) return;
      let px = w <= avail ? top : Math.floor(top * (avail / w) * 100) / 100;
      px = Math.max(floor, Math.min(top, px));
      set(px);
      for (let i = 0; i < 6 && px > floor; i++) {
        w = widest();
        if (w <= avail - 0.5) break; // слово целиком в колонке
        px = Math.max(floor, Math.floor(px * Math.min(0.99, (avail - 0.5) / w) * 100) / 100);
        set(px);
      }
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    const onFonts = () => fit();
    document.fonts?.addEventListener?.("loadingdone", onFonts);
    window.addEventListener("resize", onFonts);
    window.visualViewport?.addEventListener("resize", onFonts);
    // Настоящий шрифт мог ещё не загрузиться (или не запрашиваться, пока его не использует разметка): просим явно и пересчитываем
    const cs0 = getComputedStyle(el);
    const spec = `${cs0.fontStyle} ${cs0.fontWeight} ${Math.round(max)}px ${cs0.fontFamily}`;
    void Promise.all([document.fonts?.load(spec, children).catch(() => []), document.fonts?.ready]).then(fit);
    return () => {
      alive = false;
      ro.disconnect();
      document.fonts?.removeEventListener?.("loadingdone", onFonts);
      window.removeEventListener("resize", onFonts);
      window.visualViewport?.removeEventListener("resize", onFonts);
    };
  }, [children, max, min, floor, oneLine, fixed]);

  return (
    <Tag
      ref={ref}
      className={className}
      style={{
        fontSize: `${fixed ?? max}px`,
        hyphens: "none",
        ...(oneLine ? { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } : { overflowWrap: "normal", wordBreak: "normal" }),
      }}
      lang="ru"
    >
      {/* «Конёк-горбунок» — одно слово: после дефиса ставим «соединитель слов» U+2060 (невидимый, ширины не имеет), чтобы строка не рвалась по дефису */}
      {children.replace(/(\p{L})-(?=\p{L})/gu, "$1-\u2060")}
    </Tag>
  );
}
