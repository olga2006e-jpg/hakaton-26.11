import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { normalizeUrl, plainToHtml, sanitizeHtml, serialize, toHtml, type RichValue } from "../../utils/richText";
import styles from "./RichEditor.module.css";

/** Сколько раз родитель просил подставить содержимое (загрузка черновика, «Составить заново»): значение берётся только тогда, когда rev изменился */
interface Props {
  initial: RichValue;
  rev: number;
  onChange: (v: RichValue) => void;
  placeholder?: string;
}

const EMOJI = ["🎭", "🎟", "📅", "🕖", "📍", "⭐", "✨", "🔥", "👏", "❤️", "🎉", "🌹", "🎶", "🎬", "😊", "👉", "👇", "➡️", "✅", "❗"];
const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const MOD = mac ? "⌘" : "Ctrl+";

const P = (d: string) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const GLYPH = (t: ReactNode, style?: React.CSSProperties) => <span className={styles.glyph} style={style} aria-hidden="true">{t}</span>;

type Cmd = "bold" | "italic" | "underline" | "strike" | "link" | "quote" | "ul" | "ol" | "emoji" | "clear" | "undo" | "redo" | "code" | "spoiler";
const BUTTONS: { cmd: Cmd; label: string; keys?: string; icon: ReactNode; group: number }[] = [
  { cmd: "bold", label: "Жирный", keys: `${MOD}B`, icon: GLYPH("B", { fontWeight: 800 }), group: 0 },
  { cmd: "italic", label: "Курсив", keys: `${MOD}I`, icon: GLYPH("I", { fontStyle: "italic", fontFamily: "Georgia, serif" }), group: 0 },
  { cmd: "underline", label: "Подчёркнутый", keys: `${MOD}U`, icon: GLYPH("U", { textDecoration: "underline" }), group: 0 },
  { cmd: "strike", label: "Зачёркнутый", keys: `${MOD}⇧X`, icon: GLYPH("S", { textDecoration: "line-through" }), group: 0 },
  { cmd: "link", label: "Ссылка", keys: `${MOD}K`, icon: P("M10 13a5 5 0 0 0 7.1 0l3-3a5 5 0 0 0-7.1-7.1l-1.2 1.2M14 11a5 5 0 0 0-7.1 0l-3 3A5 5 0 0 0 11 21.1l1.2-1.2"), group: 1 },
  { cmd: "quote", label: "Цитата", icon: P("M4 6h6v6H6l-1 4H3l1-4zM14 6h6v6h-4l-1 4h-2l1-4z"), group: 1 },
  { cmd: "ul", label: "Маркированный список", icon: P("M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"), group: 1 },
  { cmd: "ol", label: "Нумерованный список", icon: P("M10 6h10M10 12h10M10 18h10M4 5l1-1v4M3.5 13h2L3.5 16h2M3.5 19h2v2h-2"), group: 1 },
  { cmd: "code", label: "Код", keys: `${MOD}⇧M`, icon: P("M8 7l-5 5 5 5M16 7l5 5-5 5"), group: 2 },
  { cmd: "spoiler", label: "Скрытый текст", keys: `${MOD}⇧P`, icon: P("M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3 3.9M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.6 9.6 0 0 0 5.4-1.6"), group: 2 },
  { cmd: "emoji", label: "Эмодзи", icon: P("M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 14a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01"), group: 2 },
  { cmd: "clear", label: "Очистить форматирование", icon: P("M4 7V4h16v3M9 20h6M12 4v16M3 3l18 18"), group: 3 },
  { cmd: "undo", label: "Отменить", keys: `${MOD}Z`, icon: P("M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"), group: 3 },
  { cmd: "redo", label: "Повторить", keys: `${MOD}⇧Z`, icon: P("M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3"), group: 3 },
];

const CODE_SEL = 'code, [style*="monospace" i]';
const closest = (n: Node | null, sel: string): HTMLElement | null => (n ? ((n.nodeType === 1 ? (n as HTMLElement) : n.parentElement)?.closest(sel) as HTMLElement | null) : null);

/** Визуальный редактор публикации (contenteditable): выделите слово и нажмите кнопку — как в редакторе сообщений Telegram. Разметка не показывается. */
export default function RichEditor({ initial, rev, onChange, placeholder = "Текст публикации" }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const saved = useRef<Range | null>(null);
  const [active, setActive] = useState<Partial<Record<Cmd, boolean>>>({});
  const [empty, setEmpty] = useState(!initial.text);
  const [panel, setPanel] = useState<"" | "link" | "emoji">("");
  const [url, setUrl] = useState("");
  const [urlError, setUrlError] = useState("");
  const [inLink, setInLink] = useState(false);
  const urlRef = useRef<HTMLInputElement>(null);

  const emit = useCallback(() => {
    if (!ref.current) return;
    const v = serialize(ref.current);
    setEmpty(!v.text && !ref.current.querySelector("li,blockquote"));
    onChange(v);
  }, [onChange]);

  // Подстановка содержимого снаружи (черновик, автотекст) — только при смене rev
  useEffect(() => {
    if (!ref.current) return;
    ref.current.innerHTML = toHtml(initial.text, initial.entities);
    setEmpty(!initial.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rev]);

  const refresh = useCallback(() => {
    const el = ref.current;
    const sel = window.getSelection();
    if (!el || !sel || !sel.rangeCount || !el.contains(sel.anchorNode)) return;
    const q = (c: string) => {
      try {
        return document.queryCommandState(c);
      } catch {
        return false;
      }
    };
    const n = sel.anchorNode;
    setActive({
      bold: q("bold"), italic: q("italic"), underline: q("underline"), strike: q("strikeThrough"), ul: q("insertUnorderedList"), ol: q("insertOrderedList"),
      link: !!closest(n, "a"), quote: !!closest(n, "blockquote"), code: !!closest(n, CODE_SEL), spoiler: !!closest(n, "[data-spoiler]"),
    });
  }, []);
  useEffect(() => {
    document.addEventListener("selectionchange", refresh);
    return () => document.removeEventListener("selectionchange", refresh);
  }, [refresh]);

  const focusEditor = () => {
    ref.current?.focus({ preventScroll: true });
    if (saved.current) {
      const s = window.getSelection();
      s?.removeAllRanges();
      s?.addRange(saved.current);
    }
  };
  const remember = () => {
    const s = window.getSelection();
    if (s && s.rangeCount && ref.current?.contains(s.anchorNode)) saved.current = s.getRangeAt(0).cloneRange();
  };
  const exec = (c: string, v?: string) => {
    ref.current?.focus({ preventScroll: true });
    // Блочные команды (списки, цитата) в Chromium уводят курсор в начало строки: возвращаем его на место
    const s0 = window.getSelection();
    const blockOf = (n: Node | null) => (closest(n, "li,blockquote,div,p") ?? ref.current) as HTMLElement;
    let keep: number | null = null;
    if (s0 && s0.rangeCount && s0.isCollapsed && ["insertUnorderedList", "insertOrderedList", "formatBlock"].includes(c)) {
      const r = document.createRange();
      r.selectNodeContents(blockOf(s0.anchorNode));
      r.setEnd(s0.anchorNode as Node, s0.anchorOffset);
      keep = r.toString().length; // сколько знаков стоит перед курсором в своей строке
    }
    document.execCommand(c, false, v);
    const s1 = window.getSelection();
    if (keep !== null && s1 && s1.rangeCount) {
      const blk = blockOf(s1.anchorNode);
      const w = document.createTreeWalker(blk, NodeFilter.SHOW_TEXT);
      let left = keep;
      let node: Node | null;
      while ((node = w.nextNode())) {
        const len = (node.nodeValue ?? "").length;
        if (left <= len) {
          s1.collapse(node, left);
          break;
        }
        left -= len;
      }
    }
    emit();
    refresh();
  };
  const selectionHtml = () => {
    const s = window.getSelection();
    if (!s || !s.rangeCount) return "";
    const d = document.createElement("div");
    d.appendChild(s.getRangeAt(0).cloneContents());
    return d.innerHTML;
  };
  /** Оборачивает выделенное (код, скрытый текст) через insertHTML, чтобы «Отменить» работало */
  const wrap = (open: string, close: string, sel: string) => {
    ref.current?.focus({ preventScroll: true });
    const host = closest(window.getSelection()?.anchorNode ?? null, sel);
    if (host) {
      const r = document.createRange();
      r.selectNode(host);
      const s = window.getSelection();
      s?.removeAllRanges();
      s?.addRange(r);
      document.execCommand("insertHTML", false, host.innerHTML);
    } else {
      const html = selectionHtml();
      if (!html) return;
      document.execCommand("insertHTML", false, `${open}${html}${close}`);
    }
    emit();
    refresh();
  };

  const openLink = () => {
    remember();
    const a = closest(window.getSelection()?.anchorNode ?? null, "a");
    setUrl(a?.getAttribute("href") ?? "");
    setInLink(!!a);
    setUrlError("");
    setPanel("link");
    setTimeout(() => urlRef.current?.focus(), 0);
  };
  const applyLink = () => {
    const u = normalizeUrl(url);
    if (!u) return setUrlError("Введите корректную ссылку, например https://example.org");
    focusEditor();
    const s = window.getSelection();
    const a = closest(s?.anchorNode ?? null, "a");
    if (a) {
      const r = document.createRange();
      r.selectNodeContents(a);
      s?.removeAllRanges();
      s?.addRange(r);
      document.execCommand("createLink", false, u);
    } else if (s && s.isCollapsed) {
      const safe = u.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
      document.execCommand("insertHTML", false, `<a href="${safe}">${safe.replace(/^mailto:/, "")}</a>&nbsp;`);
    } else document.execCommand("createLink", false, u);
    setPanel("");
    emit();
    refresh();
  };
  const removeLink = () => {
    focusEditor();
    const s = window.getSelection();
    const a = closest(s?.anchorNode ?? null, "a");
    if (a) {
      const r = document.createRange();
      r.selectNodeContents(a);
      s?.removeAllRanges();
      s?.addRange(r);
    }
    document.execCommand("unlink");
    setPanel("");
    emit();
    refresh();
  };

  const run = (cmd: Cmd) => {
    if (cmd !== "link" && cmd !== "emoji") setPanel("");
    switch (cmd) {
      case "bold": return exec("bold");
      case "italic": return exec("italic");
      case "underline": return exec("underline");
      case "strike": return exec("strikeThrough");
      case "ul": return exec("insertUnorderedList");
      case "ol": return exec("insertOrderedList");
      case "undo": return exec("undo");
      case "redo": return exec("redo");
      case "quote": {
        ref.current?.focus({ preventScroll: true });
        const q = closest(window.getSelection()?.anchorNode ?? null, "blockquote");
        if (q) {
          // убрать цитату: содержимое возвращается обычными строками
          const r = document.createRange();
          r.selectNode(q);
          const s = window.getSelection();
          s?.removeAllRanges();
          s?.addRange(r);
          document.execCommand("insertHTML", false, q.innerHTML);
          emit();
          return refresh();
        }
        return exec("formatBlock", "blockquote");
      }
      case "clear": {
        ref.current?.focus({ preventScroll: true });
        const s = window.getSelection();
        const r = s && s.rangeCount ? s.getRangeAt(0) : null;
        const within = (sel: string) => !!r && (!!closest(r.commonAncestorContainer, sel) || [...(ref.current?.querySelectorAll(sel) ?? [])].some((e) => r.intersectsNode(e)));
        document.execCommand("removeFormat"); // одним шагом снимает жирный, курсив, подчёркивание, зачёркивание, код
        if (within("a")) document.execCommand("unlink");
        if (within("blockquote")) document.execCommand("formatBlock", false, "div");
        ref.current?.querySelectorAll("[data-spoiler]").forEach((e) => r?.intersectsNode(e) && e.removeAttribute("data-spoiler"));
        emit();
        return refresh();
      }
      case "code": return wrap("<code>", "</code>", CODE_SEL);
      case "spoiler": return wrap('<span data-spoiler="1">', "</span>", "[data-spoiler]");
      case "link": return panel === "link" ? setPanel("") : openLink();
      case "emoji": {
        remember();
        return setPanel(panel === "emoji" ? "" : "emoji");
      }
    }
  };
  const insertEmoji = (e: string) => {
    focusEditor();
    document.execCommand("insertText", false, e);
    emit();
  };

  const onPaste = (ev: React.ClipboardEvent) => {
    ev.preventDefault();
    const html = ev.clipboardData.getData("text/html");
    const txt = ev.clipboardData.getData("text/plain");
    const body = html ? sanitizeHtml(html) : plainToHtml(txt);
    if (body) document.execCommand("insertHTML", false, body);
    else if (txt) document.execCommand("insertText", false, txt);
    emit();
  };
  const onKeyDown = (ev: React.KeyboardEvent) => {
    // Enter на пустой строке цитаты выходит из цитаты (как в Telegram)
    if (ev.key === "Enter" && !ev.shiftKey && !ev.metaKey && !ev.ctrlKey) {
      const s = window.getSelection();
      const q = s && s.isCollapsed ? closest(s.anchorNode, "blockquote") : null;
      if (q && (q.textContent ?? "").replace(/\u200b/g, "") === "") {
        ev.preventDefault();
        exec("formatBlock", "div");
        return;
      }
    }
    const mod = ev.metaKey || ev.ctrlKey;
    if (!mod) return;
    const k = ev.key.toLowerCase();
    const map: Record<string, Cmd | undefined> = ev.shiftKey ? { x: "strike", m: "code", p: "spoiler" } : { k: "link" };
    const cmd = map[k];
    if (cmd) {
      ev.preventDefault();
      run(cmd);
    }
  };

  return (
    <div className={styles.editor} data-testid="pub-editor-box">
      <div className={styles.toolbar} role="toolbar" aria-label="Форматирование текста" data-testid="pub-toolbar">
        {BUTTONS.map((b, i) => (
          <span key={b.cmd} className={styles.tbItem}>
            {i > 0 && BUTTONS[i - 1].group !== b.group && <span className={styles.sep} aria-hidden="true" />}
            <button
              type="button"
              className={`${styles.tb} ${active[b.cmd] || (b.cmd === "link" && panel === "link") || (b.cmd === "emoji" && panel === "emoji") ? styles.on : ""}`}
              aria-label={b.label}
              aria-pressed={!!active[b.cmd]}
              title={b.keys ? `${b.label} (${b.keys})` : b.label}
              data-testid={`fmt-${b.cmd}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => run(b.cmd)}
            >
              {b.icon}
            </button>
          </span>
        ))}
      </div>
      {panel === "link" && (
        <div className={styles.panel} data-testid="link-panel">
          <input
            ref={urlRef}
            className={styles.urlInput}
            type="url"
            inputMode="url"
            autoComplete="off"
            placeholder="https://…"
            aria-label="Адрес ссылки"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setUrlError("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyLink();
              }
              if (e.key === "Escape") setPanel("");
            }}
            data-testid="link-url"
          />
          <button type="button" className={styles.panelBtn} onClick={applyLink} data-testid="link-apply">Применить</button>
          {inLink && <button type="button" className={styles.panelBtn} onClick={removeLink} data-testid="link-remove">Убрать ссылку</button>}
          {urlError && <p className={styles.panelError} role="alert" data-testid="link-error">{urlError}</p>}
        </div>
      )}
      {panel === "emoji" && (
        <div className={styles.panel} data-testid="emoji-panel">
          {EMOJI.map((e) => (
            <button key={e} type="button" className={styles.emoji} onMouseDown={(ev) => ev.preventDefault()} onClick={() => insertEmoji(e)} aria-label={`Эмодзи ${e}`}>{e}</button>
          ))}
        </div>
      )}
      <div className={styles.surface}>
        <div
          ref={ref}
          className={styles.content}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="Текст публикации"
          data-testid="pub-editor"
          spellCheck
          onInput={emit}
          onPaste={onPaste}
          onKeyDown={onKeyDown}
          onDrop={(e) => e.preventDefault()}
          onBlur={remember}
        />
        {empty && <span className={styles.placeholder} aria-hidden="true">{placeholder}</span>}
      </div>
    </div>
  );
}
