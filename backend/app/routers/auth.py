from fastapi import APIRouter
from pydantic import BaseModel

from ..auth import parse_user
from ..config import ADMIN_IDS, DEV_MODE

router = APIRouter(prefix="/api/auth", tags=["auth"])


class AuthIn(BaseModel):
    init_data: str = ""
    dev_telegram_id: int = 0


@router.post("/telegram")
def auth_telegram(body: AuthIn):
    if DEV_MODE and body.dev_telegram_id and not body.init_data:
        uid, name, username = body.dev_telegram_id, "Dev User", "dev"
    else:
        u = parse_user(body.init_data)
        uid, name, username = u.id, u.first_name, u.username
    return {
        "telegram_id": uid,
        "first_name": name,
        "username": username,
        "is_admin": uid in ADMIN_IDS,
    }