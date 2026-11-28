import asyncio
import os

from aiogram import Bot, Dispatcher
from aiogram.filters import Command
from aiogram.types import Message
from dotenv import load_dotenv

load_dotenv()
BOT_TOKEN = os.getenv("BOT_TOKEN", "")
BOT_USERNAME = os.getenv("BOT_USERNAME", "")
# Короткое имя Mini App из BotFather (/newapp); то же значение, что VITE_APP_SHORT_NAME на фронтенде
MINI_APP_SHORT_NAME = os.getenv("MINI_APP_SHORT_NAME", "app").strip() or "app"
APP_URL = f"https://t.me/{BOT_USERNAME}/{MINI_APP_SHORT_NAME}"

dp = Dispatcher()


@dp.message(Command("start"))
async def start(m: Message):
    await m.answer(f"🎭 Афиша Театра на Покровке\n\nОткрыть витрину: {APP_URL}")


@dp.message(Command("whoami"))
async def whoami(m: Message):
    await m.answer(
        f"Ваш Telegram ID: {m.from_user.id}\n"
        "Отправьте его разработчику, чтобы получить доступ в админку."
    )


@dp.message(Command("admin"))
async def admin(m: Message):
    await m.answer(f"Личный кабинет: {APP_URL}?startapp=admin")


async def main():
    if not BOT_TOKEN or not BOT_USERNAME:
        raise SystemExit("Заполните BOT_TOKEN и BOT_USERNAME в backend/.env")
    await dp.start_polling(Bot(BOT_TOKEN))


if __name__ == "__main__":
    asyncio.run(main())
