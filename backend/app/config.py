import os
from dotenv import load_dotenv

load_dotenv()


def _flag(name: str) -> bool:
    return os.getenv(name, "false").strip().lower() == "true"


BOT_TOKEN = os.getenv("BOT_TOKEN", "")
BOT_USERNAME = os.getenv("BOT_USERNAME", "")
# Короткое имя Mini App из BotFather; должно совпадать с VITE_APP_SHORT_NAME на фронтенде
MINI_APP_SHORT_NAME = os.getenv("MINI_APP_SHORT_NAME", "app").strip() or "app"
ADMIN_IDS = {int(x) for x in os.getenv("ADMIN_IDS", "").split(",") if x.strip()}
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173")
# Только для локальной разработки: вход по X-Dev-Telegram-Id и демо-эндпоинты бронирования
DEV_MODE = _flag("DEV_MODE")
# Создавать демо-спектакли в пустой базе
SEED_DEMO = _flag("SEED_DEMO")
DB_PATH = os.getenv("DB_PATH", "data/theatre.db")

# Загруженные администратором медиафайлы (афиши, фото, ролики). Хранятся на диске, в базе — только адрес.
MEDIA_DIR = os.getenv("MEDIA_DIR", "data/media")
MAX_IMAGE_BYTES = int(os.getenv("MAX_IMAGE_BYTES", str(10 * 1024 * 1024)))
MAX_VIDEO_BYTES = int(os.getenv("MAX_VIDEO_BYTES", str(60 * 1024 * 1024)))

# --- Round 8: контакты кассы, ссылки, почта, публикации ---
# Контакты и ссылки подставляются в билеты, письма и экран подтверждения; пустое значение = «не показывать» (ничего не выдумываем)
SUPPORT_PHONE = os.getenv("SUPPORT_PHONE", "").strip()
SUPPORT_EMAIL = os.getenv("SUPPORT_EMAIL", "").strip()
VENUE_ADDRESS = os.getenv("VENUE_ADDRESS", "").strip()
PRIVACY_URL = os.getenv("PRIVACY_URL", "").strip()
TERMS_URL = os.getenv("TERMS_URL", "").strip()
# Почтовая рассылка билетов (SMTP). Без SMTP_HOST рассылка считается НЕ настроенной: билеты не отправляются, статус честно «not_configured»
SMTP_HOST = os.getenv("SMTP_HOST", "").strip()
SMTP_PORT = int(os.getenv("SMTP_PORT", "587") or 587)
SMTP_USER = os.getenv("SMTP_USER", "").strip()
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "")
SMTP_FROM = os.getenv("SMTP_FROM", "").strip()
SMTP_SECURITY = os.getenv("SMTP_SECURITY", "starttls").strip().lower()  # starttls | ssl | none (none — только для локальных тестов)
# Публикации в канал
TELEGRAM_API_BASE = os.getenv("TELEGRAM_API_BASE", "https://api.telegram.org").rstrip("/")
TELEGRAM_CHANNEL_ID = os.getenv("TELEGRAM_CHANNEL_ID", "").strip()
PUBLICATION_DRY_RUN = _flag("PUBLICATION_DRY_RUN")
# Нативная покупка включена на этом сервере (выставляется модулем оплаты): сеанс без ссылки оператора тогда тоже «в продаже»
NATIVE_PURCHASING = _flag("NATIVE_PURCHASING")
