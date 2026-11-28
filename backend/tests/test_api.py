import sqlite3
import time
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app import config
from app.main import app

from .conftest import ADMIN_ID, USER_ID, make_init_data

SHOW = {"title": "Тестовый спектакль", "duration_minutes": 120, "age_rating": 16}


def iso(delta: timedelta) -> str:
    return (datetime.now(timezone.utc) + delta).astimezone(timezone(timedelta(hours=3))).isoformat()


def perf(**kw):
    base = {"starts_at": iso(timedelta(days=10)), "ticket_url": "https://example.com/t",
            "min_price": 1000, "max_price": 3000, "status": "on_sale"}
    return {**base, **kw}


def create_show(client, headers, **kw):
    r = client.post("/api/admin/shows", json={**SHOW, **kw}, headers=headers)
    assert r.status_code == 200, r.text
    return r.json()["id"]


# --- 1. Авторизация -------------------------------------------------------

def test_valid_admin_init_data(client, admin_headers):
    assert client.get("/api/admin/shows", headers=admin_headers).status_code == 200


def test_invalid_init_data_401(client):
    r = client.get("/api/admin/shows", headers={"X-Telegram-Init-Data": "user=x&hash=bad"})
    assert r.status_code == 401


def test_init_data_signed_with_other_token_401(client):
    h = {"X-Telegram-Init-Data": make_init_data(ADMIN_ID, token="999:other")}
    assert client.get("/api/admin/shows", headers=h).status_code == 401


def test_stale_init_data_401(client):
    h = {"X-Telegram-Init-Data": make_init_data(ADMIN_ID, auth_date=int(time.time()) - 25 * 3600)}
    assert client.get("/api/admin/shows", headers=h).status_code == 401


@pytest.mark.parametrize("dev_mode", [False, True])
def test_invalid_init_data_plus_dev_header_401(client, monkeypatch, dev_mode):
    monkeypatch.setattr(config, "DEV_MODE", dev_mode)
    h = {"X-Telegram-Init-Data": "user=x&hash=bad", "X-Dev-Telegram-Id": str(ADMIN_ID)}
    assert client.get("/api/admin/shows", headers=h).status_code == 401


def test_non_admin_403(client):
    h = {"X-Telegram-Init-Data": make_init_data(USER_ID)}
    assert client.get("/api/admin/shows", headers=h).status_code == 403


def test_dev_header_rejected_without_dev_mode(client):
    r = client.get("/api/admin/shows", headers={"X-Dev-Telegram-Id": str(ADMIN_ID)})
    assert r.status_code == 401


def test_dev_header_allowed_in_dev_mode_without_init_data(client, monkeypatch):
    monkeypatch.setattr(config, "DEV_MODE", True)
    assert client.get("/api/admin/shows", headers={"X-Dev-Telegram-Id": str(ADMIN_ID)}).status_code == 200
    assert client.get("/api/admin/shows", headers={"X-Dev-Telegram-Id": str(USER_ID)}).status_code == 403


def test_body_auth(client, monkeypatch):
    ok = client.post("/api/auth/telegram", json={"init_data": make_init_data(ADMIN_ID)})
    assert ok.status_code == 200 and ok.json()["is_admin"] is True
    user = client.post("/api/auth/telegram", json={"init_data": make_init_data(USER_ID)})
    assert user.status_code == 200 and user.json()["is_admin"] is False
    # dev-идентификатор без DEV_MODE → отказ
    assert client.post("/api/auth/telegram", json={"dev_telegram_id": ADMIN_ID}).status_code == 401
    monkeypatch.setattr(config, "DEV_MODE", True)
    # невалидный initData + dev-идентификатор → 401 даже при DEV_MODE
    bad = client.post("/api/auth/telegram", json={"init_data": "hash=bad", "dev_telegram_id": ADMIN_ID})
    assert bad.status_code == 401
    dev = client.post("/api/auth/telegram", json={"dev_telegram_id": ADMIN_ID})
    assert dev.status_code == 200 and dev.json()["is_admin"] is True


# --- 2. ticket_url --------------------------------------------------------

@pytest.mark.parametrize("url", [
    "javascript:alert(1)", "JavaScript:alert(1)", "data:text/html,<b>x</b>", "file:///etc/passwd",
    "ftp://example.com/x", "https://", "http:///path", "//example.com", "example.com",
    "https://exa mple.com", "vbscript:msgbox(1)",
])
def test_unsafe_ticket_url_422(client, admin_headers, url):
    sid = create_show(client, admin_headers)
    r = client.post(f"/api/admin/shows/{sid}/performances", json=perf(ticket_url=url), headers=admin_headers)
    assert r.status_code == 422, url


def test_safe_and_empty_ticket_url(client, admin_headers):
    sid = create_show(client, admin_headers)
    for url in ("https://widget.afisha.yandex.ru/w/1?x=1", "http://localhost:8080/t", ""):
        r = client.post(f"/api/admin/shows/{sid}/performances", json=perf(ticket_url=url), headers=admin_headers)
        assert r.status_code == 200, (url, r.text)


def test_legacy_unsafe_url_not_exposed(client, admin_headers, db_path):
    sid = create_show(client, admin_headers)
    with sqlite3.connect(db_path) as c:
        c.execute("INSERT INTO performances (show_id, starts_at, ticket_url, min_price, status) VALUES (?,?,?,?,?)",
                  (sid, iso(timedelta(days=3)), "javascript:alert(1)", 500, "on_sale"))
    show = client.get(f"/api/shows/{sid}").json()
    assert show["performances"][0]["ticket_url"] == ""
    listed = next(s for s in client.get("/api/shows").json() if s["id"] == sid)
    assert listed["next_date"] is None and listed["price_from"] is None


# --- 3. Актуальность афиши -----------------------------------------------

def test_next_date_and_price_only_future_on_sale(client, admin_headers):
    sid = create_show(client, admin_headers)
    url = f"/api/admin/shows/{sid}/performances"
    future = iso(timedelta(days=5))
    for body in (
        perf(starts_at=iso(timedelta(days=-2)), min_price=100),           # прошедший
        perf(starts_at=iso(timedelta(minutes=-1)), min_price=150),        # только что начался
        perf(starts_at=iso(timedelta(days=1)), min_price=200, status="cancelled"),
        perf(starts_at=iso(timedelta(days=2)), min_price=300, status="sold_out"),
        perf(starts_at=iso(timedelta(days=3)), min_price=400, ticket_url=""),  # без ссылки
        perf(starts_at=future, min_price=1500),
        perf(starts_at=iso(timedelta(days=9)), min_price=1200),
    ):
        assert client.post(url, json=body, headers=admin_headers).status_code == 200
    s = next(s for s in client.get("/api/shows").json() if s["id"] == sid)
    assert s["next_date"] == future
    assert s["price_from"] == 1200


def test_timezone_ordering(client, admin_headers):
    """Сравнение по реальному моменту, а не по строке: 00:30+03:00 раньше 23:00Z предыдущего дня."""
    sid = create_show(client, admin_headers)
    base = (datetime.now(timezone.utc) + timedelta(days=4)).replace(hour=22, minute=0, second=0, microsecond=0)
    utc_str = base.isoformat()                                              # 22:00Z
    msk_str = (base - timedelta(hours=1)).astimezone(timezone(timedelta(hours=3))).isoformat()  # 00:00+03 = 21:00Z
    for st in (utc_str, msk_str):
        client.post(f"/api/admin/shows/{sid}/performances", json=perf(starts_at=st), headers=admin_headers)
    s = next(s for s in client.get("/api/shows").json() if s["id"] == sid)
    assert datetime.fromisoformat(s["next_date"]) == datetime.fromisoformat(msk_str)


def test_no_bookable_performances_gives_nulls(client, admin_headers):
    sid = create_show(client, admin_headers)
    client.post(f"/api/admin/shows/{sid}/performances",
                json=perf(starts_at=iso(timedelta(days=-1))), headers=admin_headers)
    s = next(s for s in client.get("/api/shows").json() if s["id"] == sid)
    assert s["next_date"] is None and s["price_from"] is None


def test_naive_date_treated_as_moscow(client, admin_headers):
    sid = create_show(client, admin_headers)
    r = client.post(f"/api/admin/shows/{sid}/performances",
                    json=perf(starts_at="2030-12-04T19:30:00"), headers=admin_headers)
    assert r.json()["starts_at"] == "2030-12-04T19:30:00+03:00"


# --- 4. Демо-данные -------------------------------------------------------

def test_no_seed_by_default(client):
    assert client.get("/api/shows").json() == []


def test_seed_demo_only_when_enabled_and_empty(db_path, monkeypatch):
    monkeypatch.setattr(config, "SEED_DEMO", True)
    with TestClient(app) as c:
        n = len(c.get("/api/shows").json())
        assert n > 0
    with TestClient(app) as c:  # повторный запуск не дублирует и не перезаписывает
        assert len(c.get("/api/shows").json()) == n


def test_seed_does_not_touch_existing_data(db_path, monkeypatch, admin_headers):
    with TestClient(app) as c:
        create_show(c, admin_headers, title="Свой спектакль")
    monkeypatch.setattr(config, "SEED_DEMO", True)
    with TestClient(app) as c:
        assert [s["title"] for s in c.get("/api/shows").json()] == ["Свой спектакль"]


# --- 5. Фиктивные транзакции ---------------------------------------------

def test_fake_booking_disabled_in_production(client, admin_headers):
    sid = create_show(client, admin_headers)
    pid = client.post(f"/api/admin/shows/{sid}/performances", json=perf(), headers=admin_headers).json()["id"]
    assert client.post(f"/api/performances/{pid}/select-seats", json={"seats": []}).status_code == 404
    assert client.post("/api/orders", json={}).status_code == 404
    assert "seats" not in client.get(f"/api/shows/{sid}").json()["performances"][0]
    assert "seats" not in client.get(f"/api/performances/{pid}").json()["performance"]


def test_fake_booking_available_in_dev(client, admin_headers, monkeypatch):
    monkeypatch.setattr(config, "DEV_MODE", True)
    assert client.post("/api/orders", json={}).json()["demo"] is True


# --- 6–7. Валидация и ошибки ---------------------------------------------

@pytest.mark.parametrize("patch", [
    {"title": ""}, {"title": "   "}, {"duration_minutes": 0}, {"duration_minutes": -5},
    {"age_rating": 17}, {"age_rating": -1}, {"rating_yandex": 11},
])
def test_show_validation_422(client, admin_headers, patch):
    assert client.post("/api/admin/shows", json={**SHOW, **patch}, headers=admin_headers).status_code == 422


@pytest.mark.parametrize("patch", [
    {"starts_at": "не дата"}, {"starts_at": "2026-13-45T25:00"}, {"starts_at": ""},
    {"ends_at": "завтра"},
    {"starts_at": "2030-01-01T19:00:00+03:00", "ends_at": "2030-01-01T18:00:00+03:00"},
    {"starts_at": "2030-01-01T19:00:00+03:00", "ends_at": "2030-01-01T19:00:00+03:00"},
    {"min_price": -1}, {"max_price": -1}, {"min_price": 5000, "max_price": 1000},
    {"status": "free"}, {"status": "ON_SALE"},
])
def test_performance_validation_422(client, admin_headers, patch):
    sid = create_show(client, admin_headers)
    r = client.post(f"/api/admin/shows/{sid}/performances", json=perf(**patch), headers=admin_headers)
    assert r.status_code == 422, patch


def test_performance_for_missing_show_404(client, admin_headers):
    r = client.post("/api/admin/shows/9999/performances", json=perf(), headers=admin_headers)
    assert r.status_code == 404


def test_missing_entities_404(client, admin_headers):
    assert client.patch("/api/admin/shows/9999", json=SHOW, headers=admin_headers).status_code == 404
    assert client.patch("/api/admin/performances/9999", json=perf(), headers=admin_headers).status_code == 404
    assert client.get("/api/shows/9999").status_code == 404
    assert client.get("/api/performances/9999").status_code == 404


def test_patch_show_accepts_full_show_in(client, admin_headers):
    sid = create_show(client, admin_headers)
    r = client.patch(f"/api/admin/shows/{sid}", json={**SHOW, "title": "Новое", "is_hit": True},
                     headers=admin_headers)
    assert r.status_code == 200 and r.json()["title"] == "Новое" and r.json()["is_hit"] is True


# --- 9. Персистентность ---------------------------------------------------

def test_data_persists_after_restart(db_path, admin_headers):
    with TestClient(app) as c:
        sid = create_show(c, admin_headers, title="Переживёт рестарт")
        c.post(f"/api/admin/shows/{sid}/performances", json=perf(), headers=admin_headers)
    with TestClient(app) as c:
        show = c.get(f"/api/shows/{sid}").json()
        assert show["title"] == "Переживёт рестарт" and len(show["performances"]) == 1
