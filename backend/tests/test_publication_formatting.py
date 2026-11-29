"""Round 9.4: форматирование публикаций (MessageEntity, UTF-16), подпись кнопки, черновики, дубли, совместимость со старой базой.
Bot API — локальная заглушка; в реальный канал ничего не уходит."""
import json
import sqlite3

import pytest

from app import config, entities as ent
from app.database import init_db
from tests.conftest import USER_ID, make_init_data
from tests.test_publications import data, post, tg  # noqa: F401  (фикстуры)

TEXT = "Привет 🎭 мир\nВторая строка"  # «мир» начинается с UTF-16-смещения 10: эмодзи занимает две единицы
BOLD = {"type": "bold", "offset": 10, "length": 3}


def sent(tg_):
    return json.loads(tg_.requests[-1][2])


def test_utf16_offsets_helpers():
    assert ent.utf16_len("мир") == 3 and ent.utf16_len("🎭") == 2 and ent.utf16_len("a🎭б") == 4
    assert ent.validate(TEXT, [BOLD]) == []
    assert any("эмодзи" in e for e in ent.validate(TEXT, [{"type": "bold", "offset": 8, "length": 3}]))  # граница посередине эмодзи
    assert ent.validate(TEXT, [{"type": "bold", "offset": 7, "length": 2}]) == []  # само эмодзи — целиком


def test_publish_sends_entities_unchanged_for_text(client, admin_headers, tg, data):
    show, _ = data
    ents = [BOLD, {"type": "italic", "offset": 0, "length": 6}, {"type": "text_link", "offset": 14, "length": 7, "url": "https://example.org/a?b=1"},
            {"type": "blockquote", "offset": 14, "length": 13}]
    r = post(client, admin_headers, show_id=show["id"], text=TEXT, entities=ents)
    assert r.status_code == 200, r.text
    p = sent(tg)
    assert tg.requests[-1][0] == "sendMessage" and p["text"] == TEXT and "parse_mode" not in p
    assert p["entities"] == sorted(ents, key=lambda e: (e["offset"], -e["length"], e["type"]))
    assert p["reply_markup"]["inline_keyboard"][0][0]["text"] == "Купить билет"


def test_caption_entities_for_media(client, admin_headers, tg, data, tmp_path, monkeypatch):
    monkeypatch.setattr(config, "MEDIA_DIR", str(tmp_path / "m"))
    show, _ = data
    url = client.post("/api/admin/media", content=b"\xff\xd8\xff\xe0" + b"\x01" * 64, headers=admin_headers).json()["url"]
    r = post(client, admin_headers, show_id=show["id"], text=TEXT, entities=[BOLD], media_url=url)
    assert r.status_code == 200
    method, ctype, body = tg.requests[0]
    assert method == "sendPhoto" and b'name="caption_entities"' in body and b'"offset": 10' in body and b'name="entities"' not in body
    assert post(client, admin_headers, show_id=show["id"], text="x" * 1025, media_url=url, idempotency_key="idem-0002").status_code == 422  # подпись — до 1024


def test_link_removal_shifts_entities(client, admin_headers, tg, data):
    show, perf = data
    link = f"https://t.me/test_bot/app?startapp=book_{show['id']}_{perf['id']}&mode=compact"
    text = f"Премьера!\n{link}\nЖирно"
    off = len("Премьера!\n") + len(link) + 1
    r = post(client, admin_headers, show_id=show["id"], performance_id=perf["id"], text=text, entities=[{"type": "bold", "offset": off, "length": 5}])
    assert r.status_code == 200
    p = sent(tg)
    assert p["text"] == "Премьера!\n\nЖирно"
    e = p["entities"][0]
    assert p["text"][e["offset"]:e["offset"] + e["length"]] == "Жирно"


@pytest.mark.parametrize("ents", [
    [{"type": "bold", "offset": 0, "length": 4}, {"type": "italic", "offset": 2, "length": 4}],  # частичное пересечение
    [{"type": "code", "offset": 0, "length": 8}, {"type": "bold", "offset": 1, "length": 2}],  # форматирование внутри кода
    [{"type": "bold", "offset": 50, "length": 3}],  # за границами
    [{"type": "bold", "offset": 0, "length": 0}],
    [{"type": "text_link", "offset": 0, "length": 3, "url": "javascript:alert(1)"}],
    [{"type": "text_link", "offset": 0, "length": 3, "url": "https://"}],
    [{"type": "text_link", "offset": 0, "length": 3}],
    [{"type": "bold", "offset": 0, "length": 3, "url": "https://example.org"}],
    [{"type": "blockquote", "offset": 0, "length": 5}, {"type": "expandable_blockquote", "offset": 1, "length": 2}],
    [{"type": "bold", "offset": 0, "length": 5}, {"type": "bold", "offset": 1, "length": 2}],
    [{"type": "custom_emoji", "offset": 0, "length": 2}],
])
def test_invalid_markup_is_rejected_before_telegram(client, admin_headers, tg, data, ents):
    show, _ = data
    r = post(client, admin_headers, show_id=show["id"], text="Привет мир, друзья", entities=ents)
    assert r.status_code == 422 and r.json()["detail"], r.text
    assert tg.requests == []


def test_nested_valid_markup_and_too_many_entities(client, admin_headers, tg, data):
    show, _ = data
    ok = [{"type": "blockquote", "offset": 0, "length": 17}, {"type": "bold", "offset": 0, "length": 6}, {"type": "italic", "offset": 3, "length": 3},
          {"type": "underline", "offset": 3, "length": 3}, {"type": "strikethrough", "offset": 7, "length": 3}, {"type": "text_link", "offset": 7, "length": 3, "url": "mailto:a@example.org"}]
    assert post(client, admin_headers, show_id=show["id"], text="Привет мир, друзья", entities=ok).status_code == 200
    many = [{"type": "bold", "offset": i, "length": 1} for i in range(101)]
    assert post(client, admin_headers, show_id=show["id"], text="а" * 120, entities=many, idempotency_key="idem-0005").status_code == 422


def test_custom_button_label_keeps_destination(client, admin_headers, tg, data):
    show, perf = data
    label = "🎟 Билеты на 4 и 5 декабря уже тут."
    link = f"https://t.me/test_bot/app?startapp=book_{show['id']}_{perf['id']}&mode=compact"
    n = client.post("/api/admin/publications/normalize", json={"show_id": show["id"], "performance_id": perf["id"], "text": "Текст", "button_text": label}, headers=admin_headers).json()
    assert n["button_text"] == label and n["link"] == link and n["errors"] == []
    assert post(client, admin_headers, show_id=show["id"], performance_id=perf["id"], button_text=label).status_code == 200
    assert sent(tg)["reply_markup"]["inline_keyboard"] == [[{"text": label, "url": link}]]
    # без конкретного сеанса — страница спектакля; подпись на адрес не влияет; «_full» сохраняется
    assert post(client, admin_headers, show_id=show["id"], button_text="Страница «show_1»", idempotency_key="idem-0006").status_code == 200
    assert sent(tg)["reply_markup"]["inline_keyboard"][0][0]["url"] == f"https://t.me/test_bot/app?startapp=show_{show['id']}"
    assert post(client, admin_headers, show_id=show["id"], performance_id=perf["id"], compact=False, button_text="Другая", idempotency_key="idem-0007").status_code == 200
    assert sent(tg)["reply_markup"]["inline_keyboard"][0][0]["url"].endswith(f"book_{show['id']}_{perf['id']}_full")


def test_button_label_validation(client, admin_headers, tg, data):
    show, _ = data
    assert post(client, admin_headers, show_id=show["id"], button_text="я" * 65).status_code == 422
    assert post(client, admin_headers, show_id=show["id"], button_text="две\nстроки", idempotency_key="idem-0008").status_code == 422
    assert tg.requests == []
    assert post(client, admin_headers, show_id=show["id"], button_text="   ", idempotency_key="idem-0009").status_code == 200  # пусто → по умолчанию
    assert sent(tg)["reply_markup"]["inline_keyboard"][0][0]["text"] == "Купить билет"
    assert post(client, admin_headers, show_id=show["id"], button_text="я" * 64, text="Другой", idempotency_key="idem-0010").status_code == 200


def test_duplicate_detection_accounts_for_formatting_and_button(client, admin_headers, tg, data):
    show, _ = data
    assert post(client, admin_headers, show_id=show["id"], text="Привет мир").status_code == 200
    assert post(client, admin_headers, show_id=show["id"], text="Привет мир", idempotency_key="idem-0002").status_code == 409  # простой текст — как раньше
    assert post(client, admin_headers, show_id=show["id"], text="Привет мир", entities=[{"type": "bold", "offset": 0, "length": 6}], idempotency_key="idem-0003").status_code == 200
    assert post(client, admin_headers, show_id=show["id"], text="Привет мир", entities=[{"type": "bold", "offset": 0, "length": 6}], idempotency_key="idem-0004").status_code == 409
    assert post(client, admin_headers, show_id=show["id"], text="Привет мир", entities=[{"type": "bold", "offset": 0, "length": 6}], button_text="Билеты", idempotency_key="idem-0005").status_code == 200
    assert post(client, admin_headers, show_id=show["id"], text="Привет мир", button_text="Билеты", idempotency_key="idem-0006").status_code == 200
    assert post(client, admin_headers, show_id=show["id"], text="Привет мир", button_text="Купить билет", idempotency_key="idem-0007").status_code == 409  # явная подпись по умолчанию = пусто


def test_test_send_uses_same_payload(client, admin_headers, tg, data):
    show, _ = data
    r = post(client, admin_headers, show_id=show["id"], text=TEXT, entities=[BOLD], button_text="Билеты", target="me")
    assert r.json()["status"] == "test_sent"
    p = sent(tg)
    assert p["chat_id"] == 1001 and p["entities"] == [BOLD] and p["reply_markup"]["inline_keyboard"][0][0]["text"] == "Билеты"


def test_normalize_matches_what_is_sent_and_reports_errors(client, admin_headers, tg, data):
    show, _ = data
    body = {"show_id": show["id"], "text": TEXT, "entities": [BOLD]}
    n = client.post("/api/admin/publications/normalize", json=body, headers=admin_headers).json()
    assert n["errors"] == [] and n["method"] == "sendMessage" and n["entities_field"] == "entities" and n["limit"] == 4096 and n["length"] == ent.utf16_len(TEXT)
    post(client, admin_headers, show_id=show["id"], text=TEXT, entities=[BOLD])
    p = sent(tg)
    assert p["text"] == n["text"] and p["entities"] == n["entities"] and p["reply_markup"]["inline_keyboard"][0][0]["text"] == n["button_text"]
    bad = client.post("/api/admin/publications/normalize", json={**body, "entities": [{"type": "bold", "offset": 8, "length": 3}]}, headers=admin_headers).json()
    assert bad["errors"] and "эмодзи" in bad["errors"][0]


def test_drafts_roundtrip_and_admin_only(client, admin_headers, tg, data):
    show, perf = data
    body = {"show_id": show["id"], "performance_id": perf["id"], "compact": False, "text": TEXT, "entities": [BOLD], "button_text": "🎟 Билеты", "media_url": None}
    d = client.post("/api/admin/publications/drafts", json=body, headers=admin_headers).json()
    assert d["compact"] is False and d["link"].endswith(f"book_{show['id']}_{perf['id']}_full") and d["button_text"] == "🎟 Билеты"
    got = client.get(f"/api/admin/publications/drafts/{d['id']}", headers=admin_headers).json()
    assert got["text"] == TEXT and got["entities"] == [BOLD] and got["performance_id"] == perf["id"]
    upd = client.put(f"/api/admin/publications/drafts/{d['id']}", json={**body, "text": "Новый", "entities": [], "compact": True}, headers=admin_headers).json()
    assert upd["text"] == "Новый" and upd["entities"] == [] and upd["compact"] is True and upd["link"].endswith("&mode=compact")
    assert len(client.get("/api/admin/publications/drafts", headers=admin_headers).json()) == 1
    assert client.put("/api/admin/publications/drafts/999", json=body, headers=admin_headers).status_code == 404
    assert client.post("/api/admin/publications/drafts", json={**body, "entities": [{"type": "bold", "offset": 99, "length": 1}]}, headers=admin_headers).status_code == 422
    u = {"X-Telegram-Init-Data": make_init_data(USER_ID)}
    assert client.get("/api/admin/publications/drafts", headers=u).status_code == 403
    assert client.post("/api/admin/publications/drafts", json=body, headers=u).status_code == 403
    assert client.post("/api/admin/publications/normalize", json=body, headers=u).status_code == 403
    assert client.delete(f"/api/admin/publications/drafts/{d['id']}", headers=admin_headers).json() == {"ok": True}
    assert client.get("/api/admin/publications/drafts", headers=admin_headers).json() == []
    assert tg.requests == []


def test_generated_draft_has_bold_title_with_utf16_length(client, admin_headers, data):
    show, perf = data
    d = client.post("/api/admin/publications/draft", json={"show_id": show["id"], "performance_id": perf["id"]}, headers=admin_headers).json()
    e = d["entities"][0]
    assert e["type"] == "bold" and e["offset"] == 0 and d["text"][:e["length"]] == "ОБЫКНОВЕННОЕ ЧУДО"


def test_old_database_is_migrated_without_losing_records(tmp_path, monkeypatch):
    path = str(tmp_path / "old.db")
    c = sqlite3.connect(path)
    c.executescript("""CREATE TABLE publications (id INTEGER PRIMARY KEY AUTOINCREMENT, idem TEXT NOT NULL UNIQUE, show_id INTEGER NOT NULL, performance_id INTEGER,
        content_hash TEXT NOT NULL, status TEXT NOT NULL, message_id INTEGER, error TEXT, created_by INTEGER, created_at TEXT DEFAULT (datetime('now')));
        INSERT INTO publications (idem, show_id, content_hash, status, message_id) VALUES ('old-key-1', 1, 'abc', 'posted', 5);""")
    c.commit(); c.close()
    monkeypatch.setattr(config, "DB_PATH", path)
    init_db(); init_db()  # повторный запуск безопасен
    c = sqlite3.connect(path)
    cols = {r[1] for r in c.execute("PRAGMA table_info(publications)")}
    assert {"entities_json", "button_text"} <= cols
    assert c.execute("SELECT idem, status, message_id, entities_json, button_text FROM publications").fetchall() == [("old-key-1", "posted", 5, None, None)]
    assert c.execute("SELECT count(*) FROM publication_drafts").fetchone()[0] == 0
