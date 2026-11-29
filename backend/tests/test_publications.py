"""Публикации в канал, постановочная группа, режим продажи. Bot API — локальная заглушка (реальный канал не используется)."""
import json
import threading
from datetime import timedelta
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from app import config
from tests.conftest import USER_ID, make_init_data
from tests.test_api import iso


class FakeTelegram(HTTPServer):
    def __init__(self):
        self.requests, self.fail = [], False
        outer = self

        class H(BaseHTTPRequestHandler):
            def do_POST(self):
                body = self.rfile.read(int(self.headers["Content-Length"]))
                outer.requests.append((self.path.rsplit("/", 1)[-1], self.headers.get("Content-Type", ""), body))
                ok = not outer.fail
                out = json.dumps({"ok": True, "result": {"message_id": 777}} if ok else {"ok": False, "description": "nope"}).encode()
                self.send_response(200 if ok else 400)
                self.send_header("Content-Length", str(len(out)))
                self.end_headers()
                self.wfile.write(out)

            def log_message(self, *a):
                pass

        super().__init__(("127.0.0.1", 0), H)
        threading.Thread(target=self.serve_forever, daemon=True).start()


@pytest.fixture
def tg(monkeypatch):
    s = FakeTelegram()
    monkeypatch.setattr(config, "TELEGRAM_API_BASE", f"http://127.0.0.1:{s.server_address[1]}")
    monkeypatch.setattr(config, "TELEGRAM_CHANNEL_ID", "@test_channel")
    monkeypatch.setattr(config, "BOT_USERNAME", "test_bot")
    monkeypatch.setattr(config, "MINI_APP_SHORT_NAME", "app")
    monkeypatch.setattr(config, "PUBLICATION_DRY_RUN", False)
    yield s
    s.shutdown()
    s.server_close()


@pytest.fixture
def data(client, admin_headers):
    show = client.post("/api/admin/shows", json={"title": "Обыкновенное чудо", "genre": "Сказка", "age_rating": 6, "short_description": "Добрая сказка"}, headers=admin_headers).json()
    perf = client.post(f"/api/admin/shows/{show['id']}/performances", json={"starts_at": "2030-12-04T19:30:00+03:00", "min_price": 6000, "max_price": 12000, "ticket_url": "https://example.org/e/1"}, headers=admin_headers).json()
    return show, perf


def post(client, headers, **kw):
    body = {"text": "Текст поста", "confirm": True, "idempotency_key": "idem-0001", **kw}
    return client.post("/api/admin/publications/publish", json=body, headers=headers)


def test_draft_and_links(client, admin_headers, tg, data):
    show, perf = data
    d = client.post("/api/admin/publications/draft", json={"show_id": show["id"], "performance_id": perf["id"]}, headers=admin_headers).json()
    assert "ОБЫКНОВЕННОЕ ЧУДО" in d["text"] and "4 декабря, 19:30" in d["text"] and "от 6000 ₽" in d["text"] and "Добрая сказка" in d["text"]
    assert d["link"] == f"https://t.me/test_bot/app?startapp=book_{show['id']}_{perf['id']}&mode=compact" and d["button_text"] == "Купить билет"
    d2 = client.post("/api/admin/publications/draft", json={"show_id": show["id"]}, headers=admin_headers).json()
    assert d2["link"] == f"https://t.me/test_bot/app?startapp=show_{show['id']}" and "📅" not in d2["text"]
    assert client.post("/api/admin/publications/draft", json={"show_id": show["id"], "performance_id": 9999}, headers=admin_headers).status_code == 404


def test_requires_admin_everywhere(client, tg, data):
    show, _ = data
    u = {"X-Telegram-Init-Data": make_init_data(USER_ID)}
    for h, code in ((u, 403), ({}, 401)):
        assert client.get("/api/admin/publications/config", headers=h).status_code == code
        assert client.post("/api/admin/publications/draft", json={"show_id": show["id"]}, headers=h).status_code == code
        assert post(client, h, show_id=show["id"]).status_code == code
        assert client.get("/api/admin/publications", headers=h).status_code == code
    assert tg.requests == []


def test_publish_text_with_inline_url_button(client, admin_headers, tg, data):
    show, perf = data
    r = post(client, admin_headers, show_id=show["id"], performance_id=perf["id"])
    assert r.status_code == 200 and r.json() == {"status": "posted", "already": False, "message_id": 777}
    method, ctype, body = tg.requests[0]
    p = json.loads(body)
    assert method == "sendMessage" and p["chat_id"] == "@test_channel" and p["text"] == "Текст поста"
    assert p["reply_markup"] == {"inline_keyboard": [[{"text": "Купить билет", "url": f"https://t.me/test_bot/app?startapp=book_{show['id']}_{perf['id']}&mode=compact"}]]}


def test_confirmation_and_validation(client, admin_headers, tg, data):
    show, _ = data
    assert post(client, admin_headers, show_id=show["id"], confirm=False).status_code == 422
    assert post(client, admin_headers, show_id=show["id"], text="").status_code == 422
    assert post(client, admin_headers, show_id=99999).status_code == 404
    assert post(client, admin_headers, show_id=show["id"], media_url="https://evil.example/a.jpg").status_code == 422
    assert post(client, admin_headers, show_id=show["id"], media_url="/media/../../etc/passwd").status_code == 422
    assert post(client, admin_headers, show_id=show["id"], text="x" * 5000).status_code == 422
    assert tg.requests == []


def test_duplicates_are_blocked(client, admin_headers, tg, data):
    show, _ = data
    assert post(client, admin_headers, show_id=show["id"]).status_code == 200
    again = post(client, admin_headers, show_id=show["id"])  # тот же ключ (двойной тап) — тот же результат, без второй отправки
    assert again.json()["already"] is True
    other = post(client, admin_headers, show_id=show["id"], idempotency_key="idem-0002")  # тот же текст новым ключом
    assert other.status_code == 409
    assert post(client, admin_headers, show_id=show["id"], idempotency_key="idem-0003", text="Другой текст").status_code == 200
    assert len(tg.requests) == 2


def test_failure_then_retry_with_same_key(client, admin_headers, tg, data):
    show, _ = data
    tg.fail = True
    assert post(client, admin_headers, show_id=show["id"]).status_code == 502
    tg.fail = False
    assert post(client, admin_headers, show_id=show["id"]).json()["status"] == "posted"
    rows = client.get("/api/admin/publications", headers=admin_headers).json()
    assert [r["status"] for r in rows] == ["posted"]


def test_publish_photo_from_uploaded_file(client, admin_headers, tg, data, tmp_path, monkeypatch):
    monkeypatch.setattr(config, "MEDIA_DIR", str(tmp_path / "m"))
    show, _ = data
    jpeg = b"\xff\xd8\xff\xe0" + b"\x01" * 64
    url = client.post("/api/admin/media", content=jpeg, headers=admin_headers).json()["url"]
    r = post(client, admin_headers, show_id=show["id"], media_url=url)
    assert r.status_code == 200
    method, ctype, body = tg.requests[0]
    assert method == "sendPhoto" and ctype.startswith("multipart/form-data") and jpeg in body
    assert b'name="caption"' in body and "Купить билет".encode() in body and b'"url"' in body


def test_not_configured_and_dry_run(client, admin_headers, tg, data, monkeypatch):
    show, _ = data
    monkeypatch.setattr(config, "TELEGRAM_CHANNEL_ID", "")
    assert post(client, admin_headers, show_id=show["id"]).status_code == 503
    assert client.get("/api/admin/publications/config", headers=admin_headers).json()["channel_configured"] is False
    monkeypatch.setattr(config, "PUBLICATION_DRY_RUN", True)
    r = post(client, admin_headers, show_id=show["id"])
    assert r.json()["status"] == "dry_run" and tg.requests == []
    monkeypatch.setattr(config, "PUBLICATION_DRY_RUN", False)
    monkeypatch.setattr(config, "TELEGRAM_CHANNEL_ID", "@test_channel")
    monkeypatch.setattr(config, "BOT_USERNAME", "")
    assert post(client, admin_headers, show_id=show["id"], idempotency_key="idem-9999").status_code == 503  # без имени бота ссылку не собрать


# ---------- постановочная группа, режим продажи ----------
def test_credits_persist_and_validate(client, admin_headers):
    credits = [{"role": "Режиссёр", "name": "Имя Фамилия", "note": "пояснение"}, {"role": "Художник", "name": "Другой Человек"}]
    s = client.post("/api/admin/shows", json={"title": "Т", "credits": credits}, headers=admin_headers).json()
    assert client.get(f"/api/shows/{s['id']}").json()["credits"][0]["name"] == "Имя Фамилия"
    assert len(client.get("/api/admin/shows", headers=admin_headers).json()[0]["credits"]) == 2
    assert client.patch(f"/api/admin/shows/{s['id']}", json={"title": "Т", "credits": []}, headers=admin_headers).json()["credits"] == []
    for bad in ([{"role": "", "name": "X"}], [{"role": "R", "name": " "}], [{"role": "R", "name": "N", "photo_url": "javascript:alert(1)"}], [{"role": "R", "name": "N"}] * 41):
        assert client.post("/api/admin/shows", json={"title": "Т", "credits": bad}, headers=admin_headers).status_code == 422


def test_sales_mode_persisted_and_validated(client, admin_headers):
    s = client.post("/api/admin/shows", json={"title": "Т"}, headers=admin_headers).json()
    url = f"/api/admin/shows/{s['id']}/performances"
    base = {"starts_at": iso(timedelta(days=9)), "min_price": 1, "max_price": 2}
    ext = client.post(url, json={**base, "sales_mode": "external", "operator": "yandex", "ticket_url": "https://tickets.example.org/e/5"}, headers=admin_headers)
    assert ext.status_code == 200 and ext.json()["sales_mode"] == "external" and ext.json()["operator"] == "yandex"
    assert client.post(url, json={**base, "sales_mode": "external", "ticket_url": ""}, headers=admin_headers).status_code == 422
    assert client.post(url, json={**base, "sales_mode": "external", "ticket_url": "http://x.example.org/e"}, headers=admin_headers).status_code == 422
    assert client.post(url, json={**base, "sales_mode": "weird"}, headers=admin_headers).status_code == 422
    assert client.post(url, json={**base, "operator": "bad op!"}, headers=admin_headers).status_code == 422
    nat = client.post(url, json={**base, "starts_at": iso(timedelta(days=10))}, headers=admin_headers).json()
    assert nat["sales_mode"] == "native"
    pub = client.get(f"/api/shows/{s['id']}").json()["performances"]
    assert {p["sales_mode"] for p in pub} == {"native", "external"}
    # без ссылки нативный сеанс «в продаже» только когда на сервере включена оплата в Telegram
    listing = client.get("/api/shows").json()
    assert listing[0]["price_from"] is not None  # есть внешний сеанс со ссылкой
    config.NATIVE_PURCHASING = False


def test_native_without_url_bookable_only_with_native_purchasing(client, admin_headers, monkeypatch):
    s = client.post("/api/admin/shows", json={"title": "Т"}, headers=admin_headers).json()
    client.post(f"/api/admin/shows/{s['id']}/performances", json={"starts_at": iso(timedelta(days=9)), "min_price": 5, "max_price": 6}, headers=admin_headers)
    assert client.get("/api/shows").json()[0]["price_from"] is None
    monkeypatch.setattr(config, "NATIVE_PURCHASING", True)
    assert client.get("/api/shows").json()[0]["price_from"] == 5


def test_link_is_only_in_button_never_in_text_or_caption(client, admin_headers, tg, data, tmp_path, monkeypatch):
    monkeypatch.setattr(config, "MEDIA_DIR", str(tmp_path / "m"))
    show, perf = data
    link = f"https://t.me/test_bot/app?startapp=book_{show['id']}_{perf['id']}&mode=compact"
    assert post(client, admin_headers, show_id=show["id"], performance_id=perf["id"], text=f"Премьера!\n{link}").status_code == 200
    p = json.loads(tg.requests[0][2])
    assert p["text"] == "Премьера!" and link not in p["text"]
    assert p["link_preview_options"] == {"is_disabled": True}
    assert p["reply_markup"]["inline_keyboard"][0][0] == {"text": "Купить билет", "url": link}
    assert post(client, admin_headers, show_id=show["id"], performance_id=perf["id"], text=link, idempotency_key="idem-0009").status_code == 422
    url = client.post("/api/admin/media", content=b"\xff\xd8\xff\xe0" + b"\x01" * 64, headers=admin_headers).json()["url"]
    assert post(client, admin_headers, show_id=show["id"], performance_id=perf["id"], text=f"Фото {link}", media_url=url, idempotency_key="idem-0010").status_code == 200
    _, _, body = tg.requests[1]
    assert link.encode() in body and body.count(link.encode()) == 1  # ссылка встречается один раз — в кнопке, не в подписи
    assert b"Photo " not in body and "Фото".encode() in body


def test_video_publication_and_deep_link_variants(client, admin_headers, tg, data, tmp_path, monkeypatch):
    monkeypatch.setattr(config, "MEDIA_DIR", str(tmp_path / "m"))
    show, perf = data
    mp4 = b"\x00\x00\x00\x18ftypisom" + b"\x00" * 64
    url = client.post("/api/admin/media", content=mp4, headers=admin_headers).json()["url"]
    assert post(client, admin_headers, show_id=show["id"], media_url=url).status_code == 200
    method, ctype, body = tg.requests[0]
    assert method == "sendVideo" and mp4 in body and f"startapp=show_{show['id']}".encode() in body
    assert post(client, admin_headers, show_id=show["id"], performance_id=perf["id"], media_url=url, idempotency_key="idem-0011").status_code == 200
    assert f"startapp=book_{show['id']}_{perf['id']}".encode() in tg.requests[1][2]


def test_test_message_goes_to_admin_chat_only(client, admin_headers, tg, data):
    from tests.conftest import ADMIN_ID
    show, perf = data
    r = post(client, admin_headers, show_id=show["id"], performance_id=perf["id"], target="me")
    assert r.status_code == 200 and r.json()["status"] == "test_sent"
    p = json.loads(tg.requests[0][2])
    assert p["chat_id"] == ADMIN_ID and p["chat_id"] != "@test_channel" and "reply_markup" in p
    assert post(client, admin_headers, show_id=show["id"], performance_id=perf["id"], target="me").status_code == 200  # пробных можно сколько угодно
    assert client.get("/api/admin/publications", headers=admin_headers).json() == []  # в журнал публикаций пробные не попадают
    assert post(client, admin_headers, show_id=show["id"], target="nobody").status_code == 422


def test_purchase_links_request_compact_mode_only_for_sessions(client, admin_headers, tg, data):
    show, perf = data
    d = client.post("/api/admin/publications/draft", json={"show_id": show["id"], "performance_id": perf["id"]}, headers=admin_headers).json()
    assert d["link"].endswith(f"startapp=book_{show['id']}_{perf['id']}&mode=compact")
    d2 = client.post("/api/admin/publications/draft", json={"show_id": show["id"]}, headers=admin_headers).json()
    assert "mode=" not in d2["link"]  # ссылка на спектакль — обычный запуск
    old = f"https://t.me/test_bot/app?startapp=book_{show['id']}_{perf['id']}"  # ссылка прежнего образца, вставленная вручную
    assert post(client, admin_headers, show_id=show["id"], performance_id=perf["id"], text=f"Текст {old}", idempotency_key="idem-0077").status_code == 200
    assert old not in json.loads(tg.requests[-1][2])["text"]


def test_compact_mode_is_per_link_in_draft_button_and_text_stripping(client, admin_headers, tg, data):
    show, perf = data
    base = f"https://t.me/test_bot/app?startapp=book_{show['id']}_{perf['id']}"
    on = client.post("/api/admin/publications/draft", json={"show_id": show["id"], "performance_id": perf["id"], "compact": True}, headers=admin_headers).json()
    off = client.post("/api/admin/publications/draft", json={"show_id": show["id"], "performance_id": perf["id"], "compact": False}, headers=admin_headers).json()
    default = client.post("/api/admin/publications/draft", json={"show_id": show["id"], "performance_id": perf["id"]}, headers=admin_headers).json()
    assert on["link"] == base + "&mode=compact" == default["link"] and on["compact"] is True
    assert off["link"] == base + "_full" and "mode=" not in off["link"] and off["compact"] is False
    # ссылка на спектакль не зависит от переключателя
    sh = client.post("/api/admin/publications/draft", json={"show_id": show["id"], "compact": False}, headers=admin_headers).json()
    assert "mode=" not in sh["link"] and sh["compact"] is None
    # кнопка в Telegram совпадает с выбранным режимом; любая форма ссылки убирается из текста
    assert post(client, admin_headers, show_id=show["id"], performance_id=perf["id"], text=f"A {off['link']} {on['link']}", compact=False, idempotency_key="idem-0101").status_code == 200
    p = json.loads(tg.requests[-1][2])
    assert p["reply_markup"]["inline_keyboard"][0][0]["url"] == off["link"] and "t.me" not in p["text"]
    assert post(client, admin_headers, show_id=show["id"], performance_id=perf["id"], text="B другой", compact=True, idempotency_key="idem-0102").status_code == 200
    assert json.loads(tg.requests[-1][2])["reply_markup"]["inline_keyboard"][0][0]["url"] == on["link"]
    assert post(client, admin_headers, show_id=show["id"], performance_id=perf["id"], text="C", idempotency_key="idem-0103").status_code == 200  # по умолчанию — компактная
    assert json.loads(tg.requests[-1][2])["reply_markup"]["inline_keyboard"][0][0]["url"].endswith("&mode=compact")


# ---------- Round 9.3: защита от дублей, несколько администраторов ----------
def test_identical_session_rejected_but_other_scene_or_time_allowed(client, admin_headers, data):
    show, perf = data
    body = {"starts_at": perf["starts_at"], "scene": perf["scene"], "min_price": 6000, "max_price": 12000, "ticket_url": "https://example.org/e/1"}
    assert client.post(f"/api/admin/shows/{show['id']}/performances", json=body, headers=admin_headers).status_code == 409
    same_instant_other_tz = {**body, "starts_at": "2030-12-04T16:30:00+00:00"}  # то же мгновение, другая запись времени
    assert client.post(f"/api/admin/shows/{show['id']}/performances", json=same_instant_other_tz, headers=admin_headers).status_code == 409
    assert client.post(f"/api/admin/shows/{show['id']}/performances", json={**body, "scene": "small"}, headers=admin_headers).status_code == 200
    assert client.post(f"/api/admin/shows/{show['id']}/performances", json={**body, "starts_at": "2030-12-05T19:30:00+03:00"}, headers=admin_headers).status_code == 200
    other = client.post("/api/admin/shows", json={"title": "Другой"}, headers=admin_headers).json()
    assert client.post(f"/api/admin/shows/{other['id']}/performances", json=body, headers=admin_headers).status_code == 200  # другой спектакль — можно
    # правка сеанса в уже занятое время тоже запрещена, а сохранение без изменений — нет
    p2 = client.post(f"/api/admin/shows/{show['id']}/performances", json={**body, "starts_at": "2030-12-09T19:30:00+03:00"}, headers=admin_headers).json()
    assert client.patch(f"/api/admin/performances/{p2['id']}", json={**body, "starts_at": perf["starts_at"]}, headers=admin_headers).status_code == 409
    assert client.patch(f"/api/admin/performances/{p2['id']}", json={**body, "starts_at": p2["starts_at"], "status": "sold_out"}, headers=admin_headers).status_code == 200


def test_show_duplicate_is_hidden_draft_needs_confirm_and_blocks_double_tap(client, admin_headers, data):
    show, perf = data
    url = f"/api/admin/shows/{show['id']}/duplicate"
    assert client.post(url, json={}, headers=admin_headers).status_code == 422  # без подтверждения копии нет
    r = client.post(url, json={"confirm": True}, headers=admin_headers)
    assert r.status_code == 201
    copy = r.json()
    assert copy["title"] == "Обыкновенное чудо (копия)" and copy["is_active"] is False and copy["id"] != show["id"]
    assert client.post(url, json={"confirm": True}, headers=admin_headers).status_code == 409  # двойной тап
    assert [s["title"] for s in client.get("/api/shows").json()] == ["Обыкновенное чудо"]  # на витрине копии нет
    admin_list = client.get("/api/admin/shows", headers=admin_headers).json()
    assert len(admin_list) == 2 and [p for s in admin_list if s["id"] == copy["id"] for p in s["performances"]] == []  # сеансы не копируются
    assert [s for s in admin_list if s["id"] == show["id"]][0]["performances"][0]["id"] == perf["id"]  # оригинал цел
    assert client.post("/api/admin/shows/9999/duplicate", json={"confirm": True}, headers=admin_headers).status_code == 404
    assert client.post(url, json={"confirm": True}).status_code == 401


def test_multiple_admins_from_comma_separated_env(client, monkeypatch):
    import subprocess
    import sys
    # Разбор переменной окружения настоящим кодом конфигурации (в отдельном процессе, чтобы не трогать загруженный config)
    out = subprocess.run([sys.executable, "-c", "from app import config; print(sorted(config.ADMIN_IDS))"], capture_output=True, text=True,
                         env={**__import__("os").environ, "ADMIN_IDS": "1001, 3003,4004", "DOTENV_PATH": "/nonexistent"}, cwd=str(__import__("pathlib").Path(config.__file__).parents[1])).stdout.strip()
    assert out == "[1001, 3003, 4004]", out
    monkeypatch.setattr(config, "ADMIN_IDS", {1001, 3003, 4004})
    for uid, want in ((1001, True), (3003, True), (4004, True), (2002, False)):
        h = {"X-Telegram-Init-Data": make_init_data(uid)}
        assert client.get("/api/admin/shows", headers=h).status_code == (200 if want else 403)
        me = client.post("/api/auth/telegram", json={"init_data": make_init_data(uid)})
        assert me.status_code == 200 and me.json()["is_admin"] is want
    monkeypatch.setattr(config, "ADMIN_IDS", {1001, 3003, 4004, 5005})  # «новый» администратор получает права без правок кода
    assert client.get("/api/admin/shows", headers={"X-Telegram-Init-Data": make_init_data(5005)}).status_code == 200


def test_catalogue_nearest_date_ignores_past_and_cancelled(client, admin_headers):
    s = client.post("/api/admin/shows", json={"title": "Только прошлое"}, headers=admin_headers).json()
    base = {"min_price": 100, "max_price": 200, "ticket_url": "https://example.org/e/1"}
    client.post(f"/api/admin/shows/{s['id']}/performances", json={**base, "starts_at": "2020-01-01T19:00:00+03:00"}, headers=admin_headers)
    assert [x for x in client.get("/api/shows").json() if x["id"] == s["id"]][0]["nearest_date"] is None  # прошедшее «ближайшим» не бывает
    client.post(f"/api/admin/shows/{s['id']}/performances", json={**base, "starts_at": "2031-05-01T19:00:00+03:00", "status": "cancelled"}, headers=admin_headers)
    assert [x for x in client.get("/api/shows").json() if x["id"] == s["id"]][0]["nearest_date"] is None  # отменённый — тоже
    client.post(f"/api/admin/shows/{s['id']}/performances", json={**base, "starts_at": "2031-06-01T19:00:00+03:00", "status": "sold_out"}, headers=admin_headers)
    client.post(f"/api/admin/shows/{s['id']}/performances", json={**base, "starts_at": "2031-07-01T19:00:00+03:00"}, headers=admin_headers)
    row = [x for x in client.get("/api/shows").json() if x["id"] == s["id"]][0]
    assert row["nearest_date"].startswith("2031-06-01")  # ближайший будущий, даже если билеты раскуплены
    assert row["next_date"] is None or row["next_date"].startswith("2031-07-01")  # дата «в продаже» считается по-прежнему отдельно
