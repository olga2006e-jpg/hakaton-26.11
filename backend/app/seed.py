import json

from . import config
from .database import db


def seed_if_empty():
    """Демо-спектакли создаются только при SEED_DEMO=true и только в пустой базе:
    существующие данные никогда не удаляются и не перезаписываются."""
    if not config.SEED_DEMO:
        return
    with db() as conn:
        if conn.execute("SELECT COUNT(*) AS c FROM shows").fetchone()["c"]:
            return

        shows = [
            # Обыкновенное чудо — премьера 4 декабря
            ("Обыкновенное чудо", "obyknovennoe-chudo",
             "Первый музыкальный спектакль в истории театра",
             "Первый в истории «Покровка.Театр» музыкальный спектакль по мотивам пьесы Евгения Шварца.\n\n"
             "История любви, неподвластной даже волшебнику, с авторской музыкой, яркими вокальными и танцевальными номерами.\n\n"
             "Зрители сидят за столиками в атмосфере театра-кабаре. Волшебник придумал сказку — и потерял над ней власть. "
             "Его герои влюбились по-настоящему, а настоящая любовь не подчиняется ни волшебству, ни королевским указам.",
             "https://images.unsplash.com/photo-1507676184212-d03ab07a01bf?w=800&h=600&fit=crop",  # театральная сцена
             120, "Музыкальный спектакль", 16,
             1, 0, 0, 0,
             "Евгений Шварц", "Ася Желвакова",
             json.dumps([
                 {"role": "Волшебник", "actor": "Андрей Сумцов"},
                 {"role": "Жена Волшебника", "actor": "Арина Селезнёва"},
                 {"role": "Медведь", "actor": "Дмитрий Росляков"},
                 {"role": "Король", "actor": "Евгений Булдаков"},
                 {"role": "Принцесса", "actor": "Алиса Шиханова"},
                 {"role": "Министр-администратор", "actor": "Дмитрий Бикбаев"},
             ], ensure_ascii=False),
             1, 0, 9.5),

            # Анна Каренина
            ("Анна Каренина", "anna-karenina",
             "Драма · Мультимедиа спектакль",
             "Первый в России драматический мультимедиа спектакль.\n\n"
             "Захватывающая история любви и страсти в двух действиях. "
             "Авторы постановки смещают акцент с темы измены на принятие и способность видеть человека таким, какой он есть.\n\n"
             "Действие разворачивается в эстетике начала XX века и сочетает классическую форму с современными сценическими технологиями.",
             "https://images.unsplash.com/photo-1514306191717-452ec28c7814?w=800&h=600&fit=crop",  # театр
             165, "Драма", 16,
             0, 1, 0, 0,
             "Лев Толстой", "Дмитрий Бикбаев",
             json.dumps([
                 {"role": "Анна Каренина", "actor": "Мария Волкова"},
                 {"role": "Алексей Каренин", "actor": "Максим Дахненко"},
                 {"role": "Алексей Вронский", "actor": "Олег Парменов"},
                 {"role": "Константин Левин", "actor": "Андрей Сумцов"},
             ], ensure_ascii=False),
             1, 1, 9.9),

            # Дубровский
            ("Дубровский", "dubrovskiy",
             "Драма по повести Пушкина",
             "Камерная драма по повести А. С. Пушкина. История любви и чести, благородства и мести.",
             "https://images.unsplash.com/photo-1503095396549-807759245b35?w=800&h=600&fit=crop",
             130, "Драма", 12,
             1, 0, 0, 0,
             "Александр Пушкин", "Сергей Посельский",
             json.dumps([
                 {"role": "Дубровский", "actor": "Актёр 1"},
                 {"role": "Маша Троекурова", "actor": "Актриса 1"},
             ], ensure_ascii=False),
             1, 2, 9.7),

            # Москва. Сумерки
            ("Москва. Сумерки", "moskva-summerki",
             "Готический водевиль",
             "Готический водевиль по мотивам произведений Алексея Толстого. Мистическая Москва на стыке эпох.",
             "https://images.unsplash.com/photo-1518998053901-5348d3969105?w=800&h=600&fit=crop",
             140, "Водевиль", 12,
             0, 1, 0, 0,
             "Алексей Толстой", "Дмитрий Бикбаев",
             json.dumps([{"role": "Главная роль", "actor": "Актёр"}], ensure_ascii=False),
             1, 3, 9.6),

            # Конёк-горбунок (Малая сцена, семейный)
            ("Конёк-горбунок", "konyok-gorbunok",
             "Сказка для всей семьи",
             "Музыкально-драматическая феерия по мотивам сказки П. Ершова. Для всей семьи.",
             "https://images.unsplash.com/photo-1516280440614-37939bbacd81?w=800&h=600&fit=crop",
             90, "Сказка", 5,
             0, 0, 0, 1,
             "Пётр Ершов", "Режиссёр",
             json.dumps([{"role": "Иванушка", "actor": "Актёр"}], ensure_ascii=False),
             1, 4, None),
        ]

        ids = []
        for s in shows:
            ids.append(conn.execute(
                """INSERT INTO shows
                   (title, slug, short_description, description, poster_url,
                    duration_minutes, genre, age_rating,
                    is_premiere, is_hit, is_world_premiere, is_family,
                    author, director, cast_json,
                    is_active, sort_order, rating_yandex)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""", s).lastrowid)

        # Сеансы
        performances = [
            (1, "2026-12-04T19:30:00+03:00", "main", "https://widget.afisha.yandex.ru/w/sessions/demo1", 1800, 4500, "on_sale"),
            (1, "2026-12-05T19:30:00+03:00", "main", "https://widget.afisha.yandex.ru/w/sessions/demo2", 1800, 4500, "on_sale"),
            (2, "2026-12-19T19:00:00+03:00", "main", "https://widget.afisha.yandex.ru/w/sessions/demo3", 2000, 5000, "on_sale"),
            (2, "2026-12-20T19:00:00+03:00", "main", "https://widget.afisha.yandex.ru/w/sessions/demo4", 2000, 5000, "on_sale"),
            (3, "2026-12-12T19:00:00+03:00", "main", "https://widget.afisha.yandex.ru/w/sessions/demo5", 1500, 4000, "on_sale"),
            (3, "2026-12-13T19:00:00+03:00", "main", "", 1500, 4000, "sold_out"),
            (4, "2026-12-08T19:00:00+03:00", "main", "https://widget.afisha.yandex.ru/w/sessions/demo6", 1500, 3500, "on_sale"),
            (5, "2026-12-06T12:00:00+03:00", "small", "https://widget.afisha.yandex.ru/w/sessions/demo7", 800, 1500, "on_sale"),
            (5, "2026-12-06T15:00:00+03:00", "small", "https://widget.afisha.yandex.ru/w/sessions/demo8", 800, 1500, "on_sale"),
        ]
        conn.executemany(
            """INSERT INTO performances
               (show_id, starts_at, scene, ticket_url, min_price, max_price, status)
               VALUES (?,?,?,?,?,?,?)""",
            [(ids[n - 1], *rest) for n, *rest in performances],
        )