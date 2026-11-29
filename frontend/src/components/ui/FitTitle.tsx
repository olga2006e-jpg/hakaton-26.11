import { useLayoutEffect, useRef, useState, type ElementType } from "react";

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
 * Заголовок Onder: переносится только МЕЖДУ словами, слова не режутся и не переносятся по слогам (hyphens: none, overflow-wrap: normal).
 * Onder очень широкий (у «Н» ширина 1.88 em), поэтому длинное слово вроде «Электрификация» не помещается в узкую колонку
 * при обычном размере. Мы измеряем самое длинное слово и уменьшаем шрифт ровно настолько, чтобы оно поместилось целиком
 * (один размер на весь заголовок), а затем проверяем результат по реальной вёрстке и при необходимости уменьшаем ещё.
 * Заголовок показывается полностью, без обрезки. В режиме oneLine (шапка выбора мест) — вся строка в одну линию с многоточием.
 */
export default function FitTitle({ as: Tag = "h1", className, max, min = 11, oneLine = false, children }: Props) {
  const ref = useRef<HTMLElement>(null);
  // min > max — «фиксированный размер» (так задан утверждённый заголовок выбора мест: 11 px); защита от выхода слова за край остаётся
  const fixed = !oneLine && min > max ? min : null;
  const [size, setSize] = useState(fixed ?? max);
  const floor = oneLine ? min : WRAP_FLOOR_PX;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const measure = () => {
      const avail = el.clientWidth;
      if (avail <= 0) return;
      const cs = getComputedStyle(el);
      ctx.font = `${cs.fontWeight} ${max}px ${cs.fontFamily}`;
      const caps = cs.textTransform === "uppercase";
      const text = caps ? children.toUpperCase() : children;
      const widest = oneLine ? Math.max(ctx.measureText(text).width, 1) : Math.max(...text.split(/\s+/).map((w) => ctx.measureText(w).width), 1);
      const natural = Math.floor(max * (avail / widest) * 0.97 * 10) / 10;
      const next = fixed ?? Math.max(floor, Math.min(max, natural));
      setSize((cur) => (Math.abs(cur - next) < 0.15 ? cur : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    // Шрифты подгружаются позже первого рендера — после загрузки меряем заново
    void document.fonts?.ready.then(measure);
    document.fonts?.addEventListener?.("loadingdone", measure);
    return () => {
      ro.disconnect();
      document.fonts?.removeEventListener?.("loadingdone", measure);
    };
  }, [children, max, floor, oneLine, fixed]);

  // Проверка по реальной вёрстке: если слово всё же шире колонки (метрики canvas чуть расходятся с вёрсткой) — уменьшаем ещё
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || oneLine) return;
    // Ширину слов берём по реальным прямоугольникам текста (выступы «чернил» за край ячейки глифа не считаются)
    const tn = [...el.childNodes].find((n) => n.nodeType === 3);
    if (!tn) return;
    const box = el.getBoundingClientRect();
    const txt = tn.textContent ?? "";
    let right = 0;
    for (const m of txt.matchAll(/\S+/g)) {
      const rg = document.createRange();
      rg.setStart(tn, m.index ?? 0);
      rg.setEnd(tn, (m.index ?? 0) + m[0].length);
      for (const r of rg.getClientRects()) right = Math.max(right, r.right);
    }
    if (right > box.right + 1 && size > floor) setSize((s) => Math.max(floor, Math.floor(s * 0.96 * 10) / 10));
  }, [size, floor, oneLine, children]);

  return (
    <Tag
      ref={ref}
      className={className}
      style={{
        fontSize: `${size}px`,
        hyphens: "none",
        ...(oneLine ? { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } : { overflowWrap: "normal", wordBreak: "normal" }),
      }}
      lang="ru"
    >
      {children}
    </Tag>
  );
}
