"""Тонкий клиент Bot API (стандартная библиотека). Исключения НЕ содержат токен, ссылок на счета и персональных данных."""
import json
import uuid
from urllib.request import Request, urlopen

from . import config


class TelegramError(RuntimeError):
    pass


def call(method: str, payload: dict, timeout: int = 15, file: tuple[str, str, bytes, str] | None = None):
    """file = (имя поля, имя файла, байты, content-type) → multipart; иначе JSON."""
    url = f"{config.TELEGRAM_API_BASE}/bot{config.BOT_TOKEN}/{method}"
    try:
        if file:
            boundary = uuid.uuid4().hex
            parts = []
            for k, v in payload.items():
                val = v if isinstance(v, str) else json.dumps(v, ensure_ascii=False)
                parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{val}\r\n'.encode())
            field, fname, data, ctype = file
            parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"; filename="{fname}"\r\nContent-Type: {ctype}\r\n\r\n'.encode() + data + b"\r\n")
            parts.append(f"--{boundary}--\r\n".encode())
            req = Request(url, data=b"".join(parts), headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
        else:
            req = Request(url, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"})
        with urlopen(req, timeout=timeout) as r:
            d = json.load(r)
        if not d.get("ok"):
            raise TelegramError("Bot API rejected request")
        return d["result"]
    except TelegramError:
        raise TelegramError(f"Telegram Bot API {method} failed") from None
    except Exception:
        raise TelegramError(f"Telegram Bot API {method} failed") from None
