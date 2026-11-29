"""Форматирование публикаций: простой текст + массив MessageEntity Telegram (каноническое представление).
Смещения и длины — в кодовых единицах UTF-16, как в Bot API. Здесь же проверка границ/вложенности/ссылок и вырезание фрагментов
с пересчётом смещений. Markdown и HTML-разметка (parse_mode) не используются."""
import re
from urllib.parse import urlsplit

TYPES = {"bold", "italic", "underline", "strikethrough", "spoiler", "code", "pre", "text_link", "blockquote", "expandable_blockquote"}
QUOTES = {"blockquote", "expandable_blockquote"}
MONO = {"code", "pre"}
MAX_ENTITIES = 100
MAX_URL = 2048
LINK_SCHEMES = {"http", "https", "tg", "mailto"}
LABELS = {"bold": "жирный", "italic": "курсив", "underline": "подчёркнутый", "strikethrough": "зачёркнутый", "spoiler": "скрытый текст", "code": "код", "pre": "блок кода", "text_link": "ссылка", "blockquote": "цитата", "expandable_blockquote": "сворачиваемая цитата"}


def utf16_len(s: str) -> int:
    return len(s.encode("utf-16-le", "surrogatepass")) // 2


def _units(s: str) -> list[int]:
    b = s.encode("utf-16-le", "surrogatepass")
    return [b[i] | (b[i + 1] << 8) for i in range(0, len(b), 2)]


def _from_units(u: list[int]) -> str:
    return b"".join(x.to_bytes(2, "little") for x in u).decode("utf-16-le", "surrogatepass")


def valid_url(url: str) -> bool:
    """Только http(s), tg:// и mailto:, без пробелов и управляющих символов; у http(s) должен быть хост."""
    if not isinstance(url, str) or not url or len(url) > MAX_URL or re.search(r"[\s\x00-\x1f\x7f]", url):
        return False
    try:
        p = urlsplit(url)
    except ValueError:
        return False
    if p.scheme.lower() not in LINK_SCHEMES:
        return False
    if p.scheme.lower() in ("http", "https"):
        return bool(p.hostname) and "." in p.hostname
    if p.scheme.lower() == "tg":
        return bool(p.netloc or p.path.strip("/"))
    return bool(p.path)  # mailto:


def validate(text: str, entities: list[dict], limit: int | None = None) -> list[str]:
    """Список понятных сообщений об ошибках на русском; пустой список — разметку можно отправлять."""
    errs: list[str] = []
    n = utf16_len(text)
    if limit is not None and n > limit:
        errs.append(f"Текст слишком длинный: {n} из {limit} знаков.")
    if len(entities) > MAX_ENTITIES:
        errs.append(f"Слишком много фрагментов с форматированием: {len(entities)} из {MAX_ENTITIES}.")
        return errs
    units = _units(text)
    items = []
    for e in entities:
        t, off, ln = e.get("type"), e.get("offset"), e.get("length")
        if t not in TYPES:
            errs.append(f"Форматирование «{t}» не поддерживается Telegram.")
            continue
        if not isinstance(off, int) or not isinstance(ln, int) or isinstance(off, bool) or isinstance(ln, bool) or off < 0 or ln <= 0 or off + ln > n:
            errs.append(f"Фрагмент «{LABELS[t]}» выходит за границы текста.")
            continue
        for edge in (off, off + ln):  # граница не может разрезать суррогатную пару (эмодзи)
            if 0 < edge < n and 0xDC00 <= units[edge] <= 0xDFFF and 0xD800 <= units[edge - 1] <= 0xDBFF:
                errs.append(f"Фрагмент «{LABELS[t]}» разрезает эмодзи пополам.")
                break
        else:
            if t == "text_link":
                if not valid_url(e.get("url") or ""):
                    errs.append("Ссылка недействительна: допустимы адреса http://, https://, tg:// и mailto:.")
                    continue
            elif e.get("url"):
                errs.append(f"У фрагмента «{LABELS[t]}» не может быть адреса.")
                continue
            items.append((off, off + ln, t))
    stack: list[tuple[int, int, str]] = []
    for off, end, t in sorted(items, key=lambda x: (x[0], -x[1])):
        while stack and stack[-1][1] <= off:
            stack.pop()
        if stack and end > stack[-1][1]:
            errs.append(f"Форматирование «{LABELS[t]}» и «{LABELS[stack[-1][2]]}» пересекается частично: разнесите их или вложите одно в другое.")
            continue
        for _, _, pt in stack:
            if pt in MONO:
                errs.append(f"Внутри кода нельзя применять другое форматирование («{LABELS[t]}»).")
            elif pt == t or (pt in QUOTES and t in QUOTES):
                errs.append(f"Форматирование «{LABELS[t]}» нельзя вкладывать в такое же.")
        stack.append((off, end, t))
    return list(dict.fromkeys(errs))


def clean(text: str, entities: list[dict], remove: list[str] = ()) -> tuple[str, list[dict]]:
    """Вырезает из текста заданные подстроки (ссылка живёт только в кнопке), обрезает пробелы по краям и пересчитывает смещения.
    Фрагменты, от которых ничего не осталось, пропадают."""
    units = _units(text)
    keep = [True] * len(units)
    for form in sorted(set(f for f in remove if f), key=len, reverse=True):
        i = text.find(form)
        while i != -1:
            a = utf16_len(text[:i])
            for k in range(a, a + utf16_len(form)):
                keep[k] = False
            i = text.find(form, i + len(form))
    cut = _from_units([u for u, k in zip(units, keep) if k])
    lead = len(cut) - len(cut.lstrip())
    trail = len(cut.rstrip()) if cut.strip() else 0
    # пробелы по краям тоже вырезаем через маску исходных единиц
    idx = [i for i, k in enumerate(keep) if k]
    for j in range(len(idx)):
        if j < utf16_len(cut[:lead]) or j >= utf16_len(cut[:trail]):
            keep[idx[j]] = False
    prefix = [0]
    for k in keep:
        prefix.append(prefix[-1] + (1 if k else 0))
    out_text = _from_units([u for u, k in zip(units, keep) if k])
    out = []
    for e in entities:
        a, b = prefix[e["offset"]], prefix[e["offset"] + e["length"]]
        if b > a:
            out.append({**e, "offset": a, "length": b - a})
    return out_text, out


def to_payload(entities: list[dict]) -> list[dict]:
    """Только поля, которые понимает Bot API, в стабильном порядке."""
    res = []
    for e in sorted(entities, key=lambda x: (x["offset"], -x["length"], x["type"])):
        d = {"type": e["type"], "offset": e["offset"], "length": e["length"]}
        if e["type"] == "text_link":
            d["url"] = e["url"]
        res.append(d)
    return res
