import hashlib
import hmac
import json
import os
import time
from urllib.parse import urlencode

# Значения окружения задаём до импорта приложения (load_dotenv их не перезапишет)
TEST_BOT_TOKEN = "123456:TEST-token-for-tests-only"
ADMIN_ID = 1001
USER_ID = 2002
os.environ["PAYMASTER_NO_AUTOINSTALL"] = "1"  # модуль оплаты подключаем в тестах вручную, не меняя lifespan общего приложения
os.environ.update(
    BOT_TOKEN=TEST_BOT_TOKEN, ADMIN_IDS=str(ADMIN_ID), DEV_MODE="false", SEED_DEMO="false",
    DB_PATH="/nonexistent/should-be-overridden.db",
)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import config  # noqa: E402
from app.main import app  # noqa: E402


def make_init_data(user_id: int, token: str = TEST_BOT_TOKEN, auth_date: int | None = None) -> str:
    """initData, подписанный так же, как это делает Telegram."""
    fields = {
        "auth_date": str(auth_date or int(time.time())),
        "query_id": "AAH-test",
        "user": json.dumps({"id": user_id, "first_name": "Test", "username": "t"}, separators=(",", ":")),
    }
    check = "\n".join(f"{k}={v}" for k, v in sorted(fields.items()))
    secret = hmac.new(b"WebAppData", token.encode(), hashlib.sha256).digest()
    fields["hash"] = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    return urlencode(fields)


@pytest.fixture
def db_path(tmp_path, monkeypatch):
    path = str(tmp_path / "test.db")
    monkeypatch.setattr(config, "DB_PATH", path)
    monkeypatch.setattr(config, "DEV_MODE", False)
    monkeypatch.setattr(config, "SEED_DEMO", False)
    return path


@pytest.fixture
def client(db_path):
    with TestClient(app) as c:
        yield c


@pytest.fixture
def admin_headers():
    return {"X-Telegram-Init-Data": make_init_data(ADMIN_ID)}
