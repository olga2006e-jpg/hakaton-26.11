"""Истории главного экрана: управление, порядок, связи со спектаклем, публичная выдача."""
import pytest

from app import config
from tests.conftest import USER_ID, make_init_data

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64
MP4 = b"\x00\x00\x00\x18ftypisom" + b"\x00" * 64


@pytest.fixture(autouse=True)
def media_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "MEDIA_DIR", str(tmp_path / "media"))


@pytest.fixture
def media(client, admin_headers):
    def up(body):
        return client.post("/api/admin/media", content=body, headers=admin_headers).json()["url"]
    return up


@pytest.fixture
def show(client, admin_headers):
    s = client.post("/api/admin/shows", json={"title": "Чудо"}, headers=admin_headers).json()
    p = client.post(f"/api/admin/shows/{s['id']}/performances", json={"starts_at": "2030-12-04T19:30:00+03:00", "min_price": 6000, "max_price": 9000, "ticket_url": "https://example.org/e/1"}, headers=admin_headers).json()
    return s, p


def create(client, h, url, **kw):
    return client.post("/api/admin/stories", json={"title": "Т", "media_url": url, **kw}, headers=h)


def test_not_configured_until_first_story(client, admin_headers, media):
    assert client.get("/api/stories").json() == {"configured": False, "items": []}
    create(client, admin_headers, media(JPEG), is_enabled=False)
    j = client.get("/api/stories").json()
    assert j == {"configured": True, "items": []}  # все выключены — это решение сотрудников, а не «ещё не настроено»


def test_crud_order_enable_and_public_feed(client, admin_headers, media, show):
    s, p = show
    a = create(client, admin_headers, media(JPEG), title="Первая", duration_ms=5000).json()
    b = create(client, admin_headers, media(MP4), title="Вторая", show_id=s["id"], performance_id=p["id"]).json()
    c = create(client, admin_headers, media(JPEG), title="Третья").json()
    assert (a["media_kind"], b["media_kind"]) == ("image", "video") and [a["sort_order"], b["sort_order"], c["sort_order"]] == [1, 2, 3]
    items = client.get("/api/stories").json()["items"]
    assert [i["title"] for i in items] == ["Первая", "Вторая", "Третья"]
    assert items[0]["duration_ms"] == 5000 and items[0]["show"] is None and items[0]["performance_id"] is None
    assert items[1]["show"]["id"] == s["id"] and items[1]["show"]["price_from"] == 6000 and items[1]["performance_id"] == p["id"]
    assert client.put("/api/admin/stories/reorder", json={"ids": [c["id"], a["id"], b["id"]]}, headers=admin_headers).status_code == 200
    assert [i["title"] for i in client.get("/api/stories").json()["items"]] == ["Третья", "Первая", "Вторая"]
    assert client.put("/api/admin/stories/reorder", json={"ids": [a["id"]]}, headers=admin_headers).status_code == 422
    body = {"title": "Первая!", "description": "Описание", "media_url": a["media_url"], "duration_ms": 9000, "is_enabled": False}
    assert client.put(f"/api/admin/stories/{a['id']}", json=body, headers=admin_headers).json()["is_enabled"] is False
    assert [i["title"] for i in client.get("/api/stories").json()["items"]] == ["Третья", "Вторая"]
    assert client.delete(f"/api/admin/stories/{c['id']}", headers=admin_headers).status_code == 204
    assert client.delete(f"/api/admin/stories/{c['id']}", headers=admin_headers).status_code == 404
    assert [r["title"] for r in client.get("/api/admin/stories", headers=admin_headers).json()] == ["Первая!", "Вторая"]


def test_replace_media_and_validation(client, admin_headers, media, show):
    s, p = show
    a = create(client, admin_headers, media(JPEG)).json()
    new = media(MP4)
    r = client.put(f"/api/admin/stories/{a['id']}", json={"title": "Т", "media_url": new}, headers=admin_headers).json()
    assert r["media_kind"] == "video" and r["media_url"] == new
    for bad in ("https://evil.example/a.jpg", "/media/../../etc/passwd", "javascript:alert(1)", ""):
        assert create(client, admin_headers, bad).status_code == 422
    url = media(JPEG)
    assert create(client, admin_headers, url, duration_ms=500).status_code == 422
    assert create(client, admin_headers, url, duration_ms=99999).status_code == 422
    assert create(client, admin_headers, url, show_id=9999).status_code == 422
    other = client.post("/api/admin/shows", json={"title": "Другой"}, headers=admin_headers).json()
    assert create(client, admin_headers, url, show_id=other["id"], performance_id=p["id"]).status_code == 422
    assert create(client, admin_headers, url, performance_id=p["id"]).status_code == 422
    assert client.put("/api/admin/stories/9999", json={"title": "x", "media_url": url}, headers=admin_headers).status_code == 404


def test_admin_only(client, admin_headers, media):
    u = {"X-Telegram-Init-Data": make_init_data(USER_ID)}
    for h, code in ((u, 403), ({}, 401)):
        assert client.get("/api/admin/stories", headers=h).status_code == code
        assert client.post("/api/admin/stories", json={"media_url": "/media/" + "a" * 32 + ".jpg"}, headers=h).status_code == code
        assert client.put("/api/admin/stories/reorder", json={"ids": []}, headers=h).status_code == code
        assert client.delete("/api/admin/stories/1", headers=h).status_code == code
    assert client.get("/api/stories").status_code == 200  # публичная выдача открыта


def test_story_survives_restart(client, admin_headers, media, db_path):
    create(client, admin_headers, media(JPEG), title="Живёт")
    from app.database import init_db
    init_db()  # «перезапуск»: повторная инициализация не стирает данные
    assert [i["title"] for i in client.get("/api/stories").json()["items"]] == ["Живёт"]


def test_inactive_show_hides_link_not_story(client, admin_headers, media, show):
    s, p = show
    create(client, admin_headers, media(JPEG), show_id=s["id"], performance_id=p["id"])
    client.delete(f"/api/admin/shows/{s['id']}", headers=admin_headers)
    it = client.get("/api/stories").json()["items"][0]
    assert it["show"] is None and it["performance_id"] is None


def test_unified_sequence_posters_photos_videos(client, admin_headers, media, show):
    s, p = show
    client.put(f"/api/admin/shows/{s['id']}", json={"title": "Чудо", "poster_url": "/posters/a.jpg"}, headers=admin_headers) if False else None
    client.patch(f"/api/admin/shows/{s['id']}", json={"title": "Чудо", "poster_url": "/posters/a.jpg"}, headers=admin_headers)
    a = client.post("/api/admin/stories", json={"kind": "poster", "show_id": s["id"]}, headers=admin_headers)
    assert a.status_code == 201 and a.json()["media_kind"] == "poster" and a.json()["media_url"] == ""
    b = create(client, admin_headers, media(JPEG), title="Фото").json()
    c = create(client, admin_headers, media(MP4), title="Видео").json()
    d = client.post("/api/admin/stories", json={"kind": "poster", "show_id": s["id"], "performance_id": p["id"], "title": "Афиша с сеансом"}, headers=admin_headers).json()
    items = client.get("/api/stories").json()["items"]
    assert [i["kind"] for i in items] == ["poster", "photo", "video", "poster"]
    assert items[0]["media"] == {"kind": "image", "src": "/posters/a.jpg"} and items[0]["title"] == "Чудо" and items[0]["show"]["id"] == s["id"]
    assert items[3]["performance_id"] == p["id"] and items[3]["title"] == "Афиша с сеансом"
    # один общий порядок для афиш и историй
    client.put("/api/admin/stories/reorder", json={"ids": [c["id"], d["id"], a.json()["id"], b["id"]]}, headers=admin_headers)
    assert [i["kind"] for i in client.get("/api/stories").json()["items"]] == ["video", "poster", "poster", "photo"]
    # афиша без спектакля — нельзя; афиша скрытого спектакля — пропускается
    assert client.post("/api/admin/stories", json={"kind": "poster"}, headers=admin_headers).status_code == 422
    assert client.post("/api/admin/stories", json={"kind": "media", "media_url": ""}, headers=admin_headers).status_code == 422
    client.delete(f"/api/admin/shows/{s['id']}", headers=admin_headers)
    assert [i["kind"] for i in client.get("/api/stories").json()["items"]] == ["video", "photo"]


def test_only_posters_and_only_independent_and_none(client, admin_headers, media, show):
    s, _ = show
    client.patch(f"/api/admin/shows/{s['id']}", json={"title": "Чудо", "poster_url": "/posters/a.jpg"}, headers=admin_headers)
    x = client.post("/api/admin/stories", json={"kind": "poster", "show_id": s["id"]}, headers=admin_headers).json()
    j = client.get("/api/stories").json()
    assert j["configured"] and [i["kind"] for i in j["items"]] == ["poster"]  # только афиши
    client.put(f"/api/admin/stories/{x['id']}", json={"kind": "poster", "show_id": s["id"], "is_enabled": False}, headers=admin_headers)
    assert client.get("/api/stories").json() == {"configured": True, "items": []}  # всё выключено → приложение откроет каталог
