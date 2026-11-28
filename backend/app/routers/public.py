from fastapi import APIRouter

from .. import config

router = APIRouter(prefix="/api", tags=["public"])


@router.get("/public-config")
def public_config():
    """Публичные сведения для экранов оформления: контакты кассы и ссылки на документы (только то, что задано в окружении)."""
    support = {k: v for k, v in {"phone": config.SUPPORT_PHONE, "email": config.SUPPORT_EMAIL, "address": config.VENUE_ADDRESS}.items() if v}
    return {"support": support, "privacy_url": config.PRIVACY_URL or None, "terms_url": config.TERMS_URL or None}
