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
