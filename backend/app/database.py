import json
import os
import sqlite3
from contextlib import contextmanager

from . import config


@contextmanager
def db():
    os.makedirs(os.path.dirname(config.DB_PATH) or ".", exist_ok=True)
    conn = sqlite3.connect(config.DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db():
    with db() as conn:
        conn.executescript("""
        CREATE TABLE IF NOT EXISTS shows (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            slug TEXT DEFAULT '',
            short_description TEXT DEFAULT '',
            description TEXT DEFAULT '',
            poster_url TEXT DEFAULT '',
            gallery_json TEXT DEFAULT '[]',
            duration_minutes INTEGER DEFAULT 120,
            genre TEXT DEFAULT '',
            age_rating INTEGER DEFAULT 16,
            is_premiere INTEGER DEFAULT 0,
            is_hit INTEGER DEFAULT 0,
            is_world_premiere INTEGER DEFAULT 0,
            is_family INTEGER DEFAULT 0,
            author TEXT DEFAULT '',
            director TEXT DEFAULT '',
            cast_json TEXT DEFAULT '[]',
            is_active INTEGER DEFAULT 1,
            sort_order INTEGER DEFAULT 0,
            rating_yandex REAL
        );
        CREATE TABLE IF NOT EXISTS performances (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            show_id INTEGER NOT NULL REFERENCES shows(id) ON DELETE CASCADE,
            starts_at TEXT NOT NULL,
            ends_at TEXT,
            scene TEXT DEFAULT 'main',
            ticket_url TEXT DEFAULT '',
            min_price INTEGER,
            max_price INTEGER,
            status TEXT DEFAULT 'on_sale',
            sales_open_at TEXT,
            availability_cached_at TEXT
        );
        CREATE TABLE IF NOT EXISTS admins (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            telegram_id INTEGER UNIQUE NOT NULL,
            name TEXT DEFAULT '',
            role TEXT DEFAULT 'editor',
            created_at TEXT DEFAULT (datetime('now'))
        );
        """)
        # Миграция: ролик для историй (адрес файла/ссылка), добавляется в уже существующие базы
        cols = {r["name"] for r in conn.execute("PRAGMA table_info(shows)").fetchall()}
        if "trailer_url" not in cols:
            conn.execute("ALTER TABLE shows ADD COLUMN trailer_url TEXT DEFAULT ''")


def show_dict(row: sqlite3.Row) -> dict:
    d = dict(row)
    d["gallery"] = json.loads(d.pop("gallery_json") or "[]")
    d["cast"] = json.loads(d.pop("cast_json") or "[]")
    for flag in ("is_premiere", "is_hit", "is_world_premiere", "is_family", "is_active"):
        d[flag] = bool(d.get(flag, 0))
    return d