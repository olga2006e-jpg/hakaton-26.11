import sqlite3
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware

from . import config
from .config import FRONTEND_URL
from .database import init_db
from .routers import admin, auth, media, promos, public, publications, shows, stories
from .seed import seed_if_empty


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    seed_if_empty()
    yield


app = FastAPI(title="Театр на Покровке — API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[FRONTEND_URL, "http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)



@app.exception_handler(sqlite3.IntegrityError)
async def integrity_error(_: Request, exc: sqlite3.IntegrityError):
    # нарушение ограничений БД (например, несуществующая связь) — ошибка данных, а не 500
    return JSONResponse(status_code=422, content={"detail": "Некорректные данные"})


app.include_router(shows.router)
app.include_router(admin.router)
app.include_router(media.router)
app.include_router(promos.router)
app.include_router(publications.router)
app.include_router(stories.router)
app.include_router(stories.public_router)
app.include_router(public.router)
app.include_router(media.public_router)
app.include_router(auth.router)


@app.get("/api/health")
def health():
    return {"ok": True}