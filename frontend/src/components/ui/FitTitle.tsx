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

/**
 * Заголовок Onder, который не режет слова посередине. Onder очень широкий (у «Н» ширина 1.88 em), поэтому длинное слово
 * вроде «Электрификация» не помещается в экран телефона при обычном размере. Мы измеряем самое длинное слово и при
 * необходимости уменьшаем шрифт ровно настолько, чтобы оно поместилось в одну строку, но не меньше читаемого `min` (11px).
 * Если и так не помещается — включаем перенос по слогам (hyphens: auto), а не «рубим» слово в случайном месте.
 */
export default function FitTitle({ as: Tag = "h1", className, max, min = 11, oneLine = false, children }: Props) {
  const ref = useRef<HTMLElement>(null);
  const [size, setSize] = useState(max);
  const [tight, setTight] = useState(false);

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
      const widest = oneLine ? Math.max(ctx.measureText(caps ? children.toUpperCase() : children).width, 1) : Math.max(...children.toUpperCase().split(/\s+/).map((w) => ctx.measureText(w).width), 1);
      const natural = Math.floor(max * (avail / widest) * 0.97 * 10) / 10;
      const next = Math.max(min, Math.min(max, natural));
      // Слово не помещается даже на минимальном читаемом размере → разрешаем перенос по слогам (hyphens: auto, lang="ru")
      setTight(oneLine ? false : natural < min);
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
  }, [children, max, min, oneLine]);

  return (
    <Tag ref={ref} className={className} data-fit={tight ? "hyphenate" : "natural"} style={{ fontSize: `${size}px`, ...(oneLine ? { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } : null), ...(tight ? { hyphens: "auto", overflowWrap: "anywhere", paddingRight: "0.45em" } : null) }} lang="ru">
      {children}
    </Tag>
  );
}
