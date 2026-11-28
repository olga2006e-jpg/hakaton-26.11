"""Оплата PayMaster TEST: согласованность суммы/мест/билетов, данные покупателя, повторные и конкурентные платежи, доставка.
Telegram Bot API и SMTP здесь подставные (локальные заглушки): это проверка логики сервера, НЕ реальный платёж."""
import asyncio
import json
import socketserver
import threading
import time
from datetime import timedelta

import pytest

from app import config
from app import paymaster_sandbox as sb
from app.main import app
from tests.conftest import ADMIN_ID, USER_ID, make_init_data
from tests.test_api import iso

app.include_router(sb.router)

SEATS = ["seat-04-02", "seat-04-03", "seat-05-01", "seat-05-02"]
INFO = {"name": "Анна Иванова", "email": "anna@example.org", "phone_number": "+79991234567"}


@pytest.fixture
def pay(client, db_path, monkeypatch, admin_headers):
    calls = []

    async def fake_bot(method, payload, timeout=15):
        calls.append((method, payload))
        if method == "createInvoiceLink":
            return "https://t.me/$FAKE" + str(len(calls))
        return {}

    monkeypatch.setattr(sb, "bot", fake_bot)
    monkeypatch.setattr(sb, "READY", True)
    monkeypatch.setattr(sb, "TOKEN", "1:TEST:abc")
    monkeypatch.setattr(config, "SUPPORT_PHONE", "8 (000) 000-00-00")
    monkeypatch.setattr(config, "SUPPORT_EMAIL", "kassa@example.org")
    monkeypatch.setattr(config, "VENUE_ADDRESS", "Тестовый адрес, 1")
    sb.init_orders()
    show = client.post("/api/admin/shows", json={"title": "Обыкновенное чудо"}, headers=admin_headers).json()
    perf = client.post(f"/api/admin/shows/{show['id']}/performances", json={"starts_at": iso(timedelta(days=5)), "min_price": 6000, "max_price": 12000, "ticket_url": ""}, headers=admin_headers).json()
    u = {"X-Telegram-Init-Data": make_init_data(USER_ID)}
    u2 = {"X-Telegram-Init-Data": make_init_data(USER_ID + 1)}

    class P:
        pass
    p = P()
    p.client, p.calls, p.show, p.perf, p.u, p.u2, p.admin = client, calls, show, perf, u, u2, admin_headers
    p.url = f"/api/performances/{perf['id']}"
    p.n = 0

    def order(seats, headers=None, promo=None, key=None):
        p.n += 1
        body = {"seat_ids": seats, "idempotency_key": key or f"key-{p.n}-{time.time_ns()}"}
        if promo:
            body["promo_code"] = promo
        return client.post(p.url + "/orders", json=body, headers=headers or u)

    def pre(o, uid=USER_ID, info=INFO, total=None, qid="q1"):
        q = {"id": qid, "from": {"id": uid}, "currency": "RUB", "total_amount": o["total_minor"] if total is None else total, "invoice_payload": o["order_id"], "order_info": info}
        asyncio.run(sb.precheckout(q))
        return calls[-1][1]

    def paid(o, uid=USER_ID, charge="ch1", info=INFO, total=None):
        msg = {"from": {"id": uid}, "successful_payment": {"currency": "RUB", "total_amount": o["total_minor"] if total is None else total, "invoice_payload": o["order_id"], "telegram_payment_charge_id": charge, "provider_payment_charge_id": "pp" + charge, "order_info": info}}
        return sb.successful(msg)

    p.order, p.pre, p.paid = order, pre, paid
    return p


def test_invoice_is_production_looking_and_collects_customer_data(pay):
    r = pay.order(SEATS[:2])
    assert r.status_code == 201, r.text
    method, inv = [c for c in pay.calls if c[0] == "createInvoiceLink"][0]
    assert inv["need_name"] and inv["need_email"] and inv["need_phone_number"]
    assert not inv.get("need_shipping_address") and not inv["is_flexible"] and not inv["send_email_to_provider"]
    assert inv["title"] == "Обыкновенное чудо" and "ТЕСТ" not in inv["title"].upper()
    assert "Тестов" not in inv["description"] and "Демонстрационная" not in inv["description"] and "Электронные билеты" in inv["description"] and len(inv["description"]) <= 255
    assert inv["prices"] == [{"label": "Билеты", "amount": 24_000_00}]
    assert inv["provider_token"] == "1:TEST:abc" and inv["payload"] == r.json()["order_id"]
    assert r.json()["total_minor"] == 24_000_00 and r.json()["test_mode"] is True


def test_full_flow_consistency_between_seats_invoice_payment_order_tickets(pay):
    seats = SEATS[:2]
    o = pay.order(seats).json()
    prices = {s: v["price_minor"] for s, v in pay.client.get(pay.url + "/seats", headers=pay.u).json()["seats"].items()}
    assert o["total_minor"] == sum(prices[s] for s in seats)
    assert pay.pre(o)["ok"] is True
    assert pay.paid(o) == o["order_id"]
    got = pay.client.get(f"/api/orders/{o['order_id']}", headers=pay.u).json()
    assert got["status"] == "confirmed" and got["total_minor"] == o["total_minor"]
    assert [t["seat_id"] for t in got["tickets"]] == seats and got["tickets_count"] == 2
    assert sum(t["price_minor"] for t in got["tickets"]) == got["total_minor"]
    assert len({t["id"] for t in got["tickets"]}) == 2 and all(t["id"].startswith("PTT-") for t in got["tickets"])
    assert all("seat-" not in t["seat_label"] and "место" in t["seat_label"] for t in got["tickets"])
    assert got["number"].startswith("PT-") and got["customer_email"] == INFO["email"]
    assert got["support"] == {"phone": "8 (000) 000-00-00", "email": "kassa@example.org", "address": "Тестовый адрес, 1"}
    # чужой заказ недоступен
    assert pay.client.get(f"/api/orders/{o['order_id']}", headers=pay.u2).status_code == 404
    # места теперь заняты
    assert pay.order(seats[:1], headers=pay.u2).status_code == 409


def test_customer_data_validation_in_precheckout(pay):
    o = pay.order(SEATS[:1]).json()
    for bad in [None, {}, {**INFO, "email": "not-an-email"}, {**INFO, "phone_number": "12"}, {**INFO, "name": " "}]:
        out = pay.pre(o, info=bad, qid="bad")
        assert out["ok"] is False and out["error_message"]
    assert pay.pre(o, total=o["total_minor"] + 100)["ok"] is False  # сумма не совпадает со счётом
    assert pay.pre(o, uid=USER_ID + 1)["ok"] is False  # чужой покупатель
    assert pay.pre(o, info=INFO, qid="good")["ok"] is True
    assert pay.paid(o) == o["order_id"]


def test_total_mismatch_never_confirms(pay):
    o = pay.order(SEATS[:2]).json()
    assert pay.pre(o)["ok"]
    assert pay.paid(o, total=12_000_00, charge="x") is None  # платёж на 12 000 по счёту на 24 000
    assert pay.client.get(f"/api/orders/{o['order_id']}", headers=pay.u).json()["status"] != "confirmed"


def test_repeated_payment_updates_issue_tickets_once(pay):
    o = pay.order(SEATS[:2]).json()
    pay.pre(o)
    assert pay.paid(o, charge="same") == o["order_id"]
    first = pay.client.get(f"/api/orders/{o['order_id']}", headers=pay.u).json()["tickets"]
    assert pay.paid(o, charge="same") is None and pay.paid(o, charge="other") is None
    assert pay.client.get(f"/api/orders/{o['order_id']}", headers=pay.u).json()["tickets"] == first
    with sb.db() as c:
        assert c.execute("SELECT COUNT(*) FROM pm_test_orders WHERE status='confirmed'").fetchone()[0] == 1


def test_payment_without_precheckout_is_not_confirmed(pay):
    o = pay.order(SEATS[:1]).json()
    assert pay.paid(o) is None
    assert pay.client.get(f"/api/orders/{o['order_id']}", headers=pay.u).json()["status"] == "awaiting_payment"


def test_cancel_releases_seats_but_not_after_precheckout(pay):
    o = pay.order(SEATS[:1]).json()
    assert pay.order(SEATS[:1], headers=pay.u2).status_code == 409
    assert pay.client.post(f"/api/orders/{o['order_id']}/cancel", headers=pay.u).json() == {"ok": True}
    assert pay.order(SEATS[:1], headers=pay.u2).status_code == 201  # место освободилось
    o2 = pay.order(SEATS[1:2]).json()
    pay.pre(o2)
    pay.client.post(f"/api/orders/{o2['order_id']}/cancel", headers=pay.u)
    assert pay.order(SEATS[1:2], headers=pay.u2).status_code == 409  # после pre-checkout провайдер может завершать оплату


def test_reservation_expiry_releases_and_late_payment_without_seats_gives_no_ticket(pay):
    o = pay.order(SEATS[:1]).json()
    with sb.db() as c:
        c.execute("UPDATE pm_test_orders SET expires=? WHERE id=?", (int(time.time()) - 5, o["order_id"]))
    assert pay.client.get(f"/api/orders/{o['order_id']}", headers=pay.u).json()["status"] == "expired"
    o2 = pay.order(SEATS[:1], headers=pay.u2).json()  # место ушло другому
    # поздняя оплата просроченного заказа, у которого уже была предоплата, но место занято → билета нет
    with sb.db() as c:
        c.execute("UPDATE pm_test_orders SET precheck='q', status='expired' WHERE id=?", (o["order_id"],))
    assert pay.paid(o, charge="late") is None
    row = pay.client.get(f"/api/orders/{o['order_id']}", headers=pay.u).json()
    assert row["status"] == "failed" and "tickets" not in row


def test_concurrent_purchases_of_the_same_seat(pay):
    results = []

    def go(h):
        results.append(pay.order(SEATS[2:3], headers=h).status_code)

    ts = [threading.Thread(target=go, args=(h,)) for h in (pay.u, pay.u2, {"X-Telegram-Init-Data": make_init_data(USER_ID + 2)})]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert sorted(results) == [201, 409, 409]


def test_idempotent_order_creation(pay):
    a = pay.order(SEATS[:1], key="same-key-123").json()
    b = pay.order(SEATS[:1], key="same-key-123").json()
    assert a["order_id"] == b["order_id"]
    assert pay.order(SEATS[1:2], key="same-key-123").status_code == 409  # тот же ключ, другие места


# ---------- промокоды ----------
def mk_promo(pay, **kw):
    body = {"code": "TEST10", "kind": "percent", "value": 10, **kw}
    r = pay.client.post("/api/admin/promos", json=body, headers=pay.admin)
    assert r.status_code == 201, r.text
    return r.json()


def test_promo_discount_is_server_side_and_consumed_on_payment(pay):
    mk_promo(pay, max_uses=1)
    q = pay.client.post(pay.url + "/promo/quote", json={"seat_ids": SEATS[:2], "code": "test10"}, headers=pay.u).json()
    assert q["valid"] and q["subtotal_minor"] == 24_000_00 and q["discount_minor"] == 2_400_00 and q["total_minor"] == 21_600_00
    o = pay.order(SEATS[:2], promo="test10").json()
    assert o["total_minor"] == 21_600_00
    inv = [c[1] for c in pay.calls if c[0] == "createInvoiceLink"][-1]
    assert inv["prices"] == [{"label": "Билеты", "amount": 24_000_00}, {"label": "Скидка", "amount": -2_400_00}]
    assert pay.pre(o)["ok"] and pay.paid(o) == o["order_id"]
    # максимум использований исчерпан
    q2 = pay.client.post(pay.url + "/promo/quote", json={"seat_ids": SEATS[2:3], "code": "TEST10"}, headers=pay.u2).json()
    assert q2["valid"] is False and "максимальное" in q2["message"]
    assert pay.order(SEATS[2:3], headers=pay.u2, promo="TEST10").status_code == 422
    assert pay.client.get("/api/admin/promos", headers=pay.admin).json()[0]["used_count"] == 1


@pytest.mark.parametrize("kw,msg", [
    ({"is_active": False}, "нет"), ({"expires_at": "2000-01-01T00:00:00+03:00"}, "истёк"),
    ({"starts_at": "2099-01-01T00:00:00+03:00"}, "ещё не действует"), ({"show_ids": [99999]}, "не подходит"),
    ({"min_order_minor": 99_999_00}, "минимальной"),
])
def test_promo_rejections(pay, kw, msg):
    mk_promo(pay, **kw)
    q = pay.client.post(pay.url + "/promo/quote", json={"seat_ids": SEATS[:1], "code": "TEST10"}, headers=pay.u).json()
    assert q["valid"] is False and msg in q["message"] and q["total_minor"] == q["subtotal_minor"]


def test_promo_admin_validation_and_auth(pay):
    c = pay.client
    assert c.post("/api/admin/promos", json={"code": "ab", "kind": "percent", "value": 10}, headers=pay.admin).status_code == 422
    assert c.post("/api/admin/promos", json={"code": "ABC", "kind": "percent", "value": 150}, headers=pay.admin).status_code == 422
    assert c.post("/api/admin/promos", json={"code": "ABC", "kind": "fixed", "value": 5}, headers=pay.admin).status_code == 422
    mk_promo(pay)
    assert c.post("/api/admin/promos", json={"code": "test10", "kind": "percent", "value": 5}, headers=pay.admin).status_code == 409
    assert c.get("/api/admin/promos", headers=pay.u).status_code == 403 and c.get("/api/admin/promos").status_code == 401
    rate = [c.post(pay.url + "/promo/quote", json={"seat_ids": SEATS[:1], "code": f"X{i}"}, headers=pay.u2).status_code for i in range(12)]
    assert 429 in rate


# ---------- доставка ----------
class FakeSMTP(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(self):
        self.messages = []

        outer = self

        class H(socketserver.StreamRequestHandler):
            def handle(self):
                w = lambda s: self.wfile.write((s + "\r\n").encode())
                w("220 fake")
                data_mode, buf = False, []
                for raw in self.rfile:
                    line = raw.decode(errors="replace").rstrip("\r\n")
                    if data_mode:
                        if line == ".":
                            outer.messages.append("\n".join(buf))
                            data_mode, buf = False, []
                            w("250 ok")
                        else:
                            buf.append(line[1:] if line.startswith("..") else line)
                        continue
                    cmd = line.upper()
                    if cmd.startswith("EHLO") or cmd.startswith("HELO"):
                        w("250 fake")
                    elif cmd.startswith(("MAIL", "RCPT", "RSET", "NOOP")):
                        w("250 ok")
                    elif cmd == "DATA":
                        data_mode = True
                        w("354 go")
                    elif cmd == "QUIT":
                        w("221 bye")
                        return
                    else:
                        w("250 ok")

        super().__init__(("127.0.0.1", 0), H)
        threading.Thread(target=self.serve_forever, daemon=True).start()


@pytest.fixture
def smtp(monkeypatch):
    s = FakeSMTP()
    monkeypatch.setattr(config, "SMTP_HOST", "127.0.0.1")
    monkeypatch.setattr(config, "SMTP_PORT", s.server_address[1])
    monkeypatch.setattr(config, "SMTP_FROM", "tickets@example.org")
    monkeypatch.setattr(config, "SMTP_SECURITY", "none")
    yield s
    s.shutdown()
    s.server_close()


def confirmed(pay, seats=SEATS[:2]):
    o = pay.order(seats).json()
    pay.pre(o)
    assert pay.paid(o) == o["order_id"]
    return o


def delivery(pay, o):
    return pay.client.get(f"/api/orders/{o['order_id']}", headers=pay.u).json()["delivery"]


def test_email_delivery_success_contains_tickets_and_qr(pay, smtp):
    o = confirmed(pay)
    asyncio.run(sb.deliver(o["order_id"]))
    assert delivery(pay, o) == {"email": "sent", "telegram": "sent"}
    assert len(smtp.messages) == 1
    raw = smtp.messages[0]
    tickets = pay.client.get(f"/api/orders/{o['order_id']}", headers=pay.u).json()["tickets"]
    for t in tickets:
        assert t["id"] in raw
    assert raw.count("Content-Type: image/png") == 2  # по QR на каждый билет
    import email as em, quopri  # noqa: E401
    msg = em.message_from_string(raw)
    body = "".join(p.get_payload(decode=True).decode("utf-8", "replace") for p in msg.walk() if p.get_content_type() in ("text/plain", "text/html"))
    assert "Обыкновенное чудо" in body and "Тестовый адрес, 1" in body and "kassa@example.org" in body and "недействителен для входа" in body
    tg = [c for c in pay.calls if c[0] == "sendMessage"]
    assert len(tg) == 1 and tg[0][1]["chat_id"] == USER_ID and "отправлены на вашу почту" in tg[0][1]["text"]


def test_email_not_configured_is_reported_honestly(pay, monkeypatch):
    monkeypatch.setattr(config, "SMTP_HOST", "")
    o = confirmed(pay)
    asyncio.run(sb.deliver(o["order_id"]))
    d = delivery(pay, o)
    assert d["email"] == "not_configured"
    tg = [c for c in pay.calls if c[0] == "sendMessage"][0][1]["text"]
    assert "отправлены на вашу почту" not in tg  # не утверждаем того, чего не было


def test_email_failure_is_retried_then_succeeds_and_never_claims_early(pay, monkeypatch):
    monkeypatch.setattr(config, "SMTP_HOST", "127.0.0.1")
    monkeypatch.setattr(config, "SMTP_PORT", 1)  # порт закрыт → отправка не удаётся
    monkeypatch.setattr(config, "SMTP_FROM", "tickets@example.org")
    monkeypatch.setattr(config, "SMTP_SECURITY", "none")
    o = confirmed(pay)
    asyncio.run(sb.deliver(o["order_id"]))
    assert delivery(pay, o)["email"] == "failed"
    with sb.db() as c:
        r = c.execute("SELECT email_attempts, email_next FROM pm_test_orders WHERE id=?", (o["order_id"],)).fetchone()
    assert r["email_attempts"] == 1 and r["email_next"] > time.time()
    # администратор чинит почту и повторяет отправку
    s = FakeSMTP()
    try:
        monkeypatch.setattr(config, "SMTP_PORT", s.server_address[1])
        assert pay.client.post(f"/api/admin/orders/{o['order_id']}/resend-email", headers=pay.u).status_code == 403
        r = pay.client.post(f"/api/admin/orders/{o['order_id']}/resend-email", headers=pay.admin)
        assert r.json() == {"email_status": "sent"} and len(s.messages) == 1
    finally:
        s.shutdown()
        s.server_close()


def test_email_gives_up_after_max_attempts(pay, monkeypatch):
    monkeypatch.setattr(config, "SMTP_HOST", "127.0.0.1")
    monkeypatch.setattr(config, "SMTP_PORT", 1)
    monkeypatch.setattr(config, "SMTP_FROM", "t@example.org")
    monkeypatch.setattr(config, "SMTP_SECURITY", "none")
    o = confirmed(pay)
    for _ in range(sb.MAX_EMAIL_ATTEMPTS):
        asyncio.run(sb.deliver_email(o["order_id"]))
    assert delivery(pay, o)["email"] == "gave_up"


def test_delivery_is_idempotent_no_duplicate_emails(pay, smtp):
    o = confirmed(pay)
    asyncio.run(sb.deliver(o["order_id"]))
    asyncio.run(sb.deliver(o["order_id"]))
    assert len(smtp.messages) == 1


def test_customer_data_is_not_logged_or_public(pay, smtp, caplog):
    caplog.set_level("DEBUG")
    o = confirmed(pay)
    asyncio.run(sb.deliver(o["order_id"]))
    text = caplog.text
    assert INFO["email"] not in text and INFO["phone_number"] not in text and "Анна" not in text and "1:TEST:abc" not in text
    # публичные ответы (каталог, сеансы) данных покупателей не содержат
    pub = json.dumps(pay.client.get("/api/shows").json()) + json.dumps(pay.client.get(f"/api/shows/{pay.show['id']}").json())
    assert INFO["email"] not in pub and "Анна" not in pub
    # на «ожидающем оплаты» заказе почта не раскрывается
    o2 = pay.order(SEATS[3:4], headers=pay.u2).json()
    assert "customer_email" not in o2


def test_old_orders_table_is_migrated(client, db_path):
    with sb.db() as c:
        c.execute("CREATE TABLE pm_test_orders (id TEXT PRIMARY KEY, uid INTEGER NOT NULL, perf INTEGER NOT NULL, idem TEXT NOT NULL, seats TEXT NOT NULL, total INTEGER NOT NULL, status TEXT NOT NULL, expires INTEGER NOT NULL, invoice TEXT, precheck TEXT, charge TEXT UNIQUE, provider_charge TEXT)")
        c.execute("INSERT INTO pm_test_orders VALUES ('old',1,1,'k','[]',100,'confirmed',0,NULL,NULL,NULL,NULL)")
    sb.init_orders()
    with sb.db() as c:
        cols = {r["name"] for r in c.execute("PRAGMA table_info(pm_test_orders)")}
        assert {"customer_email", "tickets_json", "email_status", "promo_code"} <= cols
        assert c.execute("SELECT COUNT(*) FROM pm_test_orders").fetchone()[0] == 1  # прежние записи сохранены
