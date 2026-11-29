/**
 * Форматирование публикаций. Каноническое представление — простой текст + массив MessageEntity Telegram
 * (смещения и длины в кодовых единицах UTF-16 — это ровно длина строк JavaScript). Markdown и HTML наружу не уходят:
 * HTML живёт только внутри редактора и предпросмотра и строится из (text, entities) заново.
 */

export type EntityType = "bold" | "italic" | "underline" | "strikethrough" | "spoiler" | "code" | "pre" | "text_link" | "blockquote" | "expandable_blockquote";
export interface Entity {
  type: EntityType;
  offset: number;
  length: number;
  url?: string;
}
export interface RichValue {
  text: string;
  entities: Entity[];
}

const SIMPLE: EntityType[] = ["bold", "italic", "underline", "strikethrough", "spoiler"];
const QUOTES: EntityType[] = ["blockquote", "expandable_blockquote"];
const BLOCK_TAGS = new Set(["DIV", "P", "LI", "UL", "OL", "BLOCKQUOTE", "PRE", "H1", "H2", "H3", "H4", "H5", "H6"]);

// ---------- Ссылки ----------
const SCHEMES = ["http:", "https:", "tg:", "mailto:"];

/** Приводит введённое к допустимой ссылке или возвращает null. «example.org/a» → https://example.org/a. Опасные схемы (javascript:, data:) отклоняются. */
export function normalizeUrl(raw: string): string | null {
  let s = (raw ?? "").trim();
  if (!s || s.length > 2048 || /[\s\u0000-\u001f\u007f]/.test(s)) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) {
    if (/^[^\s@/]+@[^\s@/]+\.[a-z]{2,}$/i.test(s)) s = "mailto:" + s;
    else if (/^(www\.)?[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+(:\d+)?([/?#].*)?$/u.test(s)) s = "https://" + s;
    else return null;
  }
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (!SCHEMES.includes(u.protocol)) return null;
  if ((u.protocol === "http:" || u.protocol === "https:") && !(u.hostname && u.hostname.includes("."))) return null;
  if (u.protocol === "mailto:" && !u.pathname) return null;
  if (u.protocol === "tg:" && !(u.host || u.pathname.replace(/\//g, ""))) return null;
  return s;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ---------- Нормализация набора фрагментов ----------
/** Склеивает соседние одинаковые фрагменты, убирает пустые и вложенные дубли, разрезает частичные пересечения простого форматирования. */
export function normalizeEntities(text: string, input: Entity[]): Entity[] {
  let list = input.filter((e) => e.length > 0 && e.offset >= 0 && e.offset + e.length <= text.length).map((e) => ({ ...e }));
  list = list.filter((e) => QUOTES.includes(e.type) || text.slice(e.offset, e.offset + e.length).trim() !== "");
  // 1. склейка одинаковых (кроме цитат: две цитаты подряд — разные)
  const out: Entity[] = [];
  const groups = new Map<string, Entity[]>();
  // Строки одной цитаты (браузер делает на каждую Enter отдельный blockquote) собираем в одну цитату; пустая строка между ними — две цитаты
  const quotes = list.filter((e) => QUOTES.includes(e.type)).sort((a, b) => a.offset - b.offset);
  for (const q of quotes) {
    const prev = out[out.length - 1];
    if (prev && prev.type === q.type && QUOTES.includes(prev.type) && q.offset === prev.offset + prev.length + 1 && text[prev.offset + prev.length] === "\n") prev.length = q.offset + q.length - prev.offset;
    else out.push(q);
  }
  for (const e of list) {
    if (QUOTES.includes(e.type)) continue;
    {
      const k = `${e.type}|${e.url ?? ""}`;
      groups.set(k, [...(groups.get(k) ?? []), e]);
    }
  }
  groups.forEach((g) => {
    g.sort((a, b) => a.offset - b.offset);
    let cur = g[0];
    for (const e of g.slice(1)) {
      if (e.offset <= cur.offset + cur.length) cur = { ...cur, length: Math.max(cur.offset + cur.length, e.offset + e.length) - cur.offset };
      else {
        out.push(cur);
        cur = e;
      }
    }
    out.push(cur);
  });
  // 2. внутри кода и блока кода другого форматирования быть не может
  const mono = out.filter((e) => e.type === "code" || e.type === "pre");
  let res = out.filter((e) => !mono.some((m) => m !== e && e.offset >= m.offset && e.offset + e.length <= m.offset + m.length));
  // 3. частичные пересечения простого форматирования режем по границе другого фрагмента
  for (let guard = 0; guard < 500; guard++) {
    let changed = false;
    for (const a of res) {
      if (!SIMPLE.includes(a.type)) continue;
      const b = res.find((x) => x !== a && x.offset > a.offset && x.offset < a.offset + a.length && x.offset + x.length > a.offset + a.length);
      if (b) {
        const end = a.offset + a.length;
        a.length = b.offset - a.offset;
        res.push({ ...a, offset: b.offset, length: end - b.offset });
        changed = true;
        break;
      }
    }
    if (!changed) break;
  }
  return res.sort((x, y) => x.offset - y.offset || y.length - x.length || x.type.localeCompare(y.type));
}

/** Обрезает пробелы по краям текста и сдвигает фрагменты (так же делает сервер) */
export function trimValue(text: string, ents: Entity[]): RichValue {
  const lead = text.length - text.trimStart().length;
  const t = text.trim();
  const out: Entity[] = [];
  for (const e of ents) {
    const a = Math.max(0, e.offset - lead);
    const b = Math.min(t.length, e.offset + e.length - lead);
    if (b > a) out.push({ ...e, offset: a, length: b - a });
  }
  return { text: t, entities: normalizeEntities(t, out) };
}

// ---------- DOM → (text, entities) ----------
function styleFlags(el: HTMLElement) {
  const st = el.style;
  const fw = st?.fontWeight ?? "";
  const td = `${st?.textDecoration ?? ""} ${st?.textDecorationLine ?? ""}`;
  return {
    bold: fw === "bold" || fw === "bolder" || Number(fw) >= 600,
    italic: st?.fontStyle === "italic",
    underline: /underline/.test(td),
    strike: /line-through/.test(td),
    // Chromium при вставке превращает <code> в span с моноширинным шрифтом; чужой HTML тоже часто размечает код так
    mono: /mono|courier|consolas/i.test(st?.fontFamily ?? ""),
  };
}

/** Переводит содержимое редактора в простой текст и фрагменты. Списки превращаются в строки «• …» / «1. …» (в Telegram списков нет). */
export function serialize(root: HTMLElement): RichValue {
  let out = "";
  let pending = false; // закончился блок: следующий текст начинается с новой строки
  const ents: Entity[] = [];
  const flush = () => {
    if (pending && out && !out.endsWith("\n")) out += "\n";
    pending = false;
  };
  const hasContent = (p: HTMLElement) => [...p.childNodes].some((n) => (n.nodeType === 3 ? (n.nodeValue ?? "").replace(/[​\s]/g, "") !== "" : (n as HTMLElement).tagName !== "BR"));
  type Ctx = { list?: { ordered: boolean; n: number; depth: number }; mono?: boolean };
  const walk = (node: Node, ctx: Ctx) => {
    if (node.nodeType === 3) {
      const v = (node.nodeValue ?? "").replace(/[​﻿]/g, "").replace(/ /g, " ").replace(/[\r\n]+/g, " ");
      if (!v) return;
      flush();
      out += v;
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as HTMLElement;
    const tag = el.tagName;
    if (tag === "BR") {
      const p = el.parentElement;
      if (!el.nextSibling && p && p !== root && hasContent(p)) return; // «пустышка» браузера в конце строки
      flush();
      out += "\n";
      return;
    }
    const isBlock = BLOCK_TAGS.has(tag);
    if (isBlock) {
      pending = true;
      flush();
    }
    let child: Ctx = ctx;
    if (tag === "UL" || tag === "OL") child = { list: { ordered: tag === "OL", n: 0, depth: (ctx.list?.depth ?? -1) + 1 } };
    if (tag === "LI" && ctx.list) {
      ctx.list.n += 1;
      flush();
      out += "  ".repeat(ctx.list.depth) + (ctx.list.ordered ? `${ctx.list.n}. ` : "• ");
    }
    const start = out.length;
    const sf = styleFlags(el);
    el.childNodes.forEach((c) => walk(c, child));
    let end = out.length;
    const add = (type: EntityType, extra?: Partial<Entity>) => end > start && ents.push({ type, offset: start, length: end - start, ...extra });
    if (isBlock) pending = true;
    if (tag === "BLOCKQUOTE") {
      while (end > start && /\s/.test(out[end - 1])) end--;
      add(el.hasAttribute("data-expandable") ? "expandable_blockquote" : "blockquote");
    } else if (tag === "PRE") {
      while (end > start && /\s/.test(out[end - 1])) end--;
      add("pre");
    } else {
      if (tag === "B" || tag === "STRONG" || sf.bold) add("bold");
      if (tag === "I" || tag === "EM" || sf.italic) add("italic");
      if (tag === "U" || tag === "INS" || sf.underline) add("underline");
      if (tag === "S" || tag === "STRIKE" || tag === "DEL" || sf.strike) add("strikethrough");
      if ((tag === "CODE" || sf.mono) && el.parentElement?.tagName !== "PRE") add("code");
      if (el.hasAttribute("data-spoiler")) add("spoiler");
      if (tag === "A") {
        const url = normalizeUrl(el.getAttribute("href") ?? "");
        if (url) add("text_link", { url });
      }
    }
  };
  root.childNodes.forEach((n) => walk(n, {}));
  return trimValue(out, ents);
}

// ---------- (text, entities) → HTML (редактор и предпросмотр) ----------
const TAGS: Record<EntityType, [string, string]> = {
  bold: ["<b>", "</b>"],
  italic: ["<i>", "</i>"],
  underline: ["<u>", "</u>"],
  strikethrough: ["<s>", "</s>"],
  spoiler: ['<span data-spoiler="1">', "</span>"],
  code: ["<code>", "</code>"],
  pre: ["<pre>", "</pre>"],
  text_link: ["", "</a>"],
  blockquote: ["<blockquote>", "</blockquote>"],
  expandable_blockquote: ['<blockquote data-expandable="1">', "</blockquote>"],
};

/** Безопасная разметка: весь текст экранируется, адреса проверяются, теги — только из белого списка. */
export function toHtml(text: string, entities: Entity[]): string {
  const list = entities
    .filter((e) => e.length > 0 && e.offset >= 0 && e.offset + e.length <= text.length && (e.type !== "text_link" || normalizeUrl(e.url ?? "")))
    .sort((a, b) => a.offset - b.offset || b.length - a.length);
  const plain = (s: string) => esc(s).replace(/\n/g, "<br>");
  const render = (from: number, to: number, items: Entity[]): string => {
    let html = "";
    let cur = from;
    let i = 0;
    while (i < items.length) {
      const e = items[i++];
      if (e.offset < cur) continue; // пересечение, которое сервер отклонит; здесь просто пропускаем
      const end = e.offset + e.length;
      const inner: Entity[] = [];
      while (i < items.length && items[i].offset < end) inner.push(items[i++]);
      html += plain(text.slice(cur, e.offset));
      const open = e.type === "text_link" ? `<a href="${esc(normalizeUrl(e.url ?? "") ?? "")}" rel="noopener noreferrer" target="_blank">` : TAGS[e.type][0];
      html += open + render(e.offset, end, inner) + TAGS[e.type][1];
      cur = end;
    }
    return html + plain(text.slice(cur, to));
  };
  return render(0, text.length, list);
}

// ---------- Вставка из буфера обмена ----------
const SKIP = new Set(["SCRIPT", "STYLE", "HEAD", "META", "TITLE", "TEMPLATE", "IFRAME", "OBJECT", "NOSCRIPT", "LINK", "SVG", "CANVAS", "VIDEO", "AUDIO", "IMG", "INPUT", "BUTTON", "SELECT", "TEXTAREA"]);
const AS_DIV = new Set(["DIV", "P", "H1", "H2", "H3", "H4", "H5", "H6", "TR", "SECTION", "ARTICLE", "HEADER", "FOOTER", "TABLE", "FIGURE", "DD", "DT"]);

/** Приводит вставленный HTML (Telegram, Word, Google Docs, сайты) к разрешённому набору: b i u s a blockquote ul ol li div br code pre.
 *  Строится заново из текста и белого списка — скрипты, стили, обработчики, картинки и чужие атрибуты не переносятся. */
export function sanitizeHtml(html: string): string {
  const src = new DOMParser().parseFromString(html, "text/html").body;
  const dst = document.createElement("div");
  const make = (tag: string, parent: HTMLElement, attrs: Record<string, string> = {}) => {
    const e = document.createElement(tag);
    Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v));
    parent.appendChild(e);
    return e;
  };
  const walk = (node: Node, parent: HTMLElement, inPre: boolean) => {
    if (node.nodeType === 3) {
      let v = node.nodeValue ?? "";
      if (!inPre) {
        if (/^\s*$/.test(v) && /[\r\n]/.test(v)) return; // форматирование исходного кода между тегами
        v = v.replace(/[\r\n\t ]+/g, " ");
      }
      if (v) parent.appendChild(document.createTextNode(v));
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();
    if (SKIP.has(tag)) return;
    if (tag === "BR") return void make("br", parent);
    const sf = styleFlags(el);
    // Google Docs оборачивает весь фрагмент в <b style="font-weight:normal">
    const normalWeight = ["normal", "400", "300"].includes(el.style?.fontWeight ?? "");
    let cur = parent;
    const wrap = (t: string, attrs?: Record<string, string>) => (cur = make(t, cur, attrs));
    let pre = inPre;
    if ((tag === "B" || tag === "STRONG") && !normalWeight) wrap("b");
    else if (sf.bold) wrap("b");
    if (tag === "I" || tag === "EM" || sf.italic) wrap("i");
    if (tag === "U" || tag === "INS" || sf.underline) wrap("u");
    if (tag === "S" || tag === "STRIKE" || tag === "DEL" || sf.strike) wrap("s");
    if (tag === "A") {
      const url = normalizeUrl(el.getAttribute("href") ?? "");
      if (url) wrap("a", { href: url });
    }
    if ((tag === "CODE" || sf.mono) && !inPre) wrap("code");
    if (el.hasAttribute("data-spoiler") || el.classList?.contains("tg-spoiler")) wrap("span", { "data-spoiler": "1" });
    if (tag === "PRE") {
      wrap("pre");
      pre = true;
    }
    if (tag === "BLOCKQUOTE") wrap("blockquote", el.hasAttribute("data-expandable") ? { "data-expandable": "1" } : {});
    if (tag === "UL" || tag === "OL") wrap(tag.toLowerCase());
    if (tag === "LI") wrap("li");
    if (AS_DIV.has(tag)) wrap("div");
    el.childNodes.forEach((c) => walk(c, cur, pre));
  };
  src.childNodes.forEach((n) => walk(n, dst, false));
  // пустые обёртки без содержимого не нужны
  dst.querySelectorAll("b,i,u,s,a,code,span,blockquote,li,ul,ol,div").forEach((e) => {
    if (!e.textContent && !e.querySelector("br")) e.remove();
  });
  return dst.innerHTML;
}

export const plainToHtml = (t: string) => esc(t).replace(/\r?\n/g, "<br>");
