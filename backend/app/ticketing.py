"""Электронные билеты: QR-код, письмо, отправка по SMTP, сообщение в Telegram.
Ничего не пишем в журнал, кроме технических статусов: адрес почты, имя и телефон в логи не попадают."""
import html
import io
import re
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr, make_msgid

import segno

from . import config
from .timeutil import THEATRE_TZ, try_parse_dt

MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"]
DEMO_LINE = "Демонстрационная покупка: билет недействителен для входа."
EMAIL_RE = re.compile(r"^[^\s@<>\"',;:]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$")


class MailError(RuntimeError):
    """Ошибка отправки без деталей (в них могут быть адреса)."""


def smtp_configured() -> bool:
    return bool(config.SMTP_HOST and config.SMTP_FROM)


def ru_when(starts_at: str) -> str:
    d = try_parse_dt(starts_at).astimezone(THEATRE_TZ)
    return f"{d.day} {MONTHS[d.month - 1]}, {d:%H:%M}"


def qr_png(payload: str) -> bytes:
    buf = io.BytesIO()
    segno.make(payload, error="m").save(buf, kind="png", scale=6, border=2)
    return buf.getvalue()


def qr_payload(ticket_id: str, demo: bool) -> str:
    # В тестовых билетах префикс DEMO: сканер/кассир сразу видит, что вход по нему невозможен. Проверочного эндпоинта нет.
    return f"{'DEMO' if demo else 'PT'}:{ticket_id}"


def support_lines() -> list[str]:
    return [x for x in (config.SUPPORT_PHONE, config.SUPPORT_EMAIL) if x]


def build_email(order: dict) -> EmailMessage:
    """order: title, starts_at, number, tickets[{id, seat_label}], customer_name, customer_email, test_mode."""
    demo = bool(order.get("test_mode"))
    when = ru_when(order["starts_at"])
    msg = EmailMessage()
    msg["Subject"] = f"Билеты: {order['title']}, {when} · заказ {order['number']}"
    msg["From"] = formataddr(("Покровка.Театр", config.SMTP_FROM))
    msg["To"] = order["customer_email"]
    msg["Message-ID"] = make_msgid(domain=(config.SMTP_FROM.split("@")[-1] or "localhost"))
    support = support_lines()
    venue = config.VENUE_ADDRESS
    text = [f"Заказ {order['number']}", f"{order['title']}", f"{when}"]
    if venue:
        text.append(venue)
    text.append("")
    for t in order["tickets"]:
        text += [f"Билет {t['id']}", f"Место: {t['seat_label']}", ""]
    if demo:
        text.append(DEMO_LINE)
    if support:
        text += ["", "По вопросам заказа: " + ", ".join(support)]
    msg.set_content("\n".join(text))

    cards = []
    for i, t in enumerate(order["tickets"]):
        cards.append(
            f'<table role="presentation" style="border:1px solid #222;margin:0 0 16px;width:100%;max-width:520px"><tr>'
            f'<td style="padding:14px;font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#222">'
            f'<div style="font-size:18px;font-weight:bold">{html.escape(order["title"])}</div>'
            f'<div>{html.escape(when)}</div>' + (f'<div>{html.escape(venue)}</div>' if venue else "") +
            f'<div style="margin-top:8px"><b>{html.escape(t["seat_label"])}</b></div>'
            f'<div style="color:#666;font-size:12px">Заказ {html.escape(order["number"])} · билет {html.escape(t["id"])}</div>'
            + (f'<div style="margin-top:6px;color:#ad283c;font-size:12px">{DEMO_LINE}</div>' if demo else "") +
            f'</td><td style="padding:14px;width:140px"><img src="cid:qr{i}" width="120" height="120" alt="QR"></td></tr></table>'
        )
    foot = ("<p style=\"font-family:Arial,sans-serif;font-size:13px;color:#444\">По вопросам заказа: " + html.escape(", ".join(support)) + "</p>") if support else ""
    msg.add_alternative("<html><body>" + "".join(cards) + foot + "</body></html>", subtype="html")
    html_part = msg.get_payload()[1]
    for i, t in enumerate(order["tickets"]):
        html_part.add_related(qr_png(qr_payload(t["id"], demo)), maintype="image", subtype="png", cid=f"<qr{i}>", filename=f"{t['id']}.png")
    return msg


def send_email(msg: EmailMessage, timeout: int = 20) -> None:
    """Отправляет письмо. Успех = SMTP-сервер принял сообщение. Любая ошибка → MailError без подробностей."""
    try:
        if config.SMTP_SECURITY == "ssl":
            smtp = smtplib.SMTP_SSL(config.SMTP_HOST, config.SMTP_PORT, timeout=timeout, context=ssl.create_default_context())
        else:
            smtp = smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT, timeout=timeout)
        with smtp:
            smtp.ehlo()
            if config.SMTP_SECURITY == "starttls":
                smtp.starttls(context=ssl.create_default_context())
                smtp.ehlo()
            if config.SMTP_USER:
                smtp.login(config.SMTP_USER, config.SMTP_PASSWORD)
            refused = smtp.send_message(msg)
            if refused:
                raise MailError("recipient refused")
    except MailError:
        raise
    except Exception:
        raise MailError("smtp send failed") from None


def telegram_text(order: dict) -> str:
    when = ru_when(order["starts_at"])
    lines = [f"Заказ {order['number']} оплачен", f"{order['title']}", f"{when}", f"Билетов: {len(order['tickets'])}"]
    if order.get("email_status") == "sent":
        lines.append("Электронные билеты отправлены на вашу почту.")
    else:
        lines.append("Электронные билеты придут на указанную почту.")
    if order.get("test_mode"):
        lines.append(DEMO_LINE)
    support = support_lines()
    if support:
        lines.append("Вопросы по заказу: " + ", ".join(support))
    return "\n".join(lines)
