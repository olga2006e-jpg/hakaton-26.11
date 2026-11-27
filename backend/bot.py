import asyncio
import os

from aiogram import Bot, Dispatcher
from aiogram.filters import Command
from aiogram.types import Message
from dotenv import load_dotenv

load_dotenv()
BOT_TOKEN = os.getenv("BOT_TOKEN", "")
APP_URL = f"https://t.me/{os.getenv('BOT_USERNAME', '')}/app"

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
    await dp.start_polling(Bot(BOT_TOKEN))


if __name__ == "__main__":
    asyncio.run(main())