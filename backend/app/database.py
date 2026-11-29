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
        if "credits_json" not in cols:  # структурированная постановочная группа
            conn.execute("ALTER TABLE shows ADD COLUMN credits_json TEXT DEFAULT '[]'")
        pcols = {r["name"] for r in conn.execute("PRAGMA table_info(performances)").fetchall()}
        if "sales_mode" not in pcols:  # native | external
            conn.execute("ALTER TABLE performances ADD COLUMN sales_mode TEXT DEFAULT 'native'")
        if "operator" not in pcols:
            conn.execute("ALTER TABLE performances ADD COLUMN operator TEXT DEFAULT ''")
        # Round 9.4: форматирование и подпись кнопки у записей публикаций (старые записи остаются как есть — значения NULL)
        pubcols = {r["name"] for r in conn.execute("PRAGMA table_info(publications)").fetchall()}
        if pubcols and "entities_json" not in pubcols:
            conn.execute("ALTER TABLE publications ADD COLUMN entities_json TEXT")
        if pubcols and "button_text" not in pubcols:
            conn.execute("ALTER TABLE publications ADD COLUMN button_text TEXT")
        conn.executescript("""
        CREATE TABLE IF NOT EXISTS promos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            code TEXT NOT NULL UNIQUE,
            kind TEXT NOT NULL,                -- percent | fixed
            value INTEGER NOT NULL,            -- проценты или копейки
            starts_at TEXT, expires_at TEXT,
            max_uses INTEGER, max_uses_per_user INTEGER,
            min_order_minor INTEGER NOT NULL DEFAULT 0,
            show_ids TEXT NOT NULL DEFAULT '[]',
            is_active INTEGER NOT NULL DEFAULT 1,
            used_count INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS publications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            idem TEXT NOT NULL UNIQUE,
            show_id INTEGER NOT NULL, performance_id INTEGER,
            content_hash TEXT NOT NULL,
            status TEXT NOT NULL,              -- sending | posted | failed | dry_run
            message_id INTEGER, error TEXT,
            created_by INTEGER, created_at TEXT DEFAULT (datetime('now')),
            entities_json TEXT, button_text TEXT
        );
        CREATE TABLE IF NOT EXISTS publication_drafts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            show_id INTEGER NOT NULL, performance_id INTEGER,
            compact INTEGER NOT NULL DEFAULT 1,
            text TEXT NOT NULL DEFAULT '',
            entities_json TEXT NOT NULL DEFAULT '[]',
            button_text TEXT NOT NULL DEFAULT '',
            media_url TEXT NOT NULL DEFAULT '',
            created_by INTEGER, created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS stories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL DEFAULT '',
            description TEXT NOT NULL DEFAULT '',
            media_url TEXT NOT NULL,            -- /media/<id>.<ext>, загружено через кабинет
            media_kind TEXT NOT NULL,           -- image | video
            duration_ms INTEGER NOT NULL DEFAULT 7000,   -- только для фото; у видео — фактическая длина
            show_id INTEGER, performance_id INTEGER,
            sort_order INTEGER NOT NULL DEFAULT 0,
            is_enabled INTEGER NOT NULL DEFAULT 1,
            created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
        );
        """)


def show_dict(row: sqlite3.Row) -> dict:
    d = dict(row)
    d["gallery"] = json.loads(d.pop("gallery_json") or "[]")
    d["cast"] = json.loads(d.pop("cast_json") or "[]")
    d["credits"] = json.loads(d.pop("credits_json", None) or "[]")
    for flag in ("is_premiere", "is_hit", "is_world_premiere", "is_family", "is_active"):
        d[flag] = bool(d.get(flag, 0))
    return d