import json

from .database import db


def seed_if_empty():
    with db() as conn:
        if conn.execute("SELECT COUNT(*) AS c FROM shows").fetchone()["c"]:
            return
        shows = [
            ("Женитьба Фигаро", "Комедия интриг по Бомарше",
             "Один безумный день в доме графа Альмавивы…",
             "https://picsum.photos/seed/figaro/600/800",
             165, "Комедия", 16, 1, "Иван Иванов",
             json.dumps(["Актёр 1", "Актёр 2"], ensure_ascii=False)),
            ("Гроза", "Драма по пьесе А. Н. Островского",
             "История Катерины в купеческом городе Калинове…",
             "https://picsum.photos/seed/groza/600/800",
             150, "Драма", 12, 0, "Пётр Петров",
             json.dumps(["Актёр 3", "Актёр 4"], ensure_ascii=False)),
        ]
        for s in shows:
            conn.execute(
                """INSERT INTO shows
                   (title, short_description, description, poster_url,
                    duration_minutes, genre, age_rating, is_premiere, director, cast_json)
                   VALUES (?,?,?,?,?,?,?,?,?,?)""", s)
        conn.executemany(
            """INSERT INTO performances (show_id, starts_at, scene, ticket_url, min_price, max_price)
               VALUES (?,?,?,?,?,?)""",
            [
                (1, "2026-12-12T19:00:00+03:00", "Основная сцена", "https://pokrovka-teatr.ru/afisha", 1200, 3500),
                (1, "2026-12-20T19:00:00+03:00", "Основная сцена", "https://pokrovka-teatr.ru/afisha", 1200, 3500),
                (2, "2026-12-15T19:00:00+03:00", "Малая сцена", "https://pokrovka-teatr.ru/afisha", 900, 2500),
            ],
        )