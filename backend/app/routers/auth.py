from fastapi import APIRouter
from pydantic import BaseModel

from .. import config
from ..auth import parse_user

router = APIRouter(prefix="/api/auth", tags=["auth"])


class AuthIn(BaseModel):
    init_data: str = ""
    dev_telegram_id: int = 0


@router.post("/telegram")
def auth_telegram(body: AuthIn):
    # Та же логика, что в require_admin: невалидный initData → 401 даже при DEV_MODE
    if not body.init_data and config.DEV_MODE and body.dev_telegram_id:
        uid, name, username = body.dev_telegram_id, "Dev User", "dev"
    else:
        u = parse_user(body.init_data)
        uid, name, username = u.id, u.first_name, u.username
    return {
        "telegram_id": uid,
        "first_name": name,
        "username": username,
        "is_admin": uid in config.ADMIN_IDS,
    }
