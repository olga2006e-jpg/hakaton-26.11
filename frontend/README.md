# Покровка.Театр — Telegram Mini App (frontend)

React 18 + Vite + TypeScript, CSS Modules, Telegram Web App API. Без UI-библиотек: JS ≈ 74 КБ gzip.

Путь зрителя: **пост в канале → `t.me/BOT/app?startapp=show_42` → страница спектакля → выбор билетов → «Оплатить» → билетная система (`Telegram.WebApp.openLink`)**. Всё, кроме самой оплаты, внутри Telegram.

---

## 1. Анализ дизайна pokrovka-teatr.ru

Значения сняты с живого сайта (computed styles в браузере).

| Элемент | На сайте | В приложении |
|---|---|---|
| Фон | `#FBF6F0` тёплый кремовый | `--bg` (светлая тема) |
| Акцент (кнопки «Билеты», «Купить билеты») | `#AD283C` бордовый | `--accent` |
| Текст | `#222222` | `--text` |
| Линии сетки меню, рамки | 1px `#222` | `--line` |
| Заголовки | **Onder** — широкий акцидентный гротеск, ЗАГЛАВНЫЕ | **Unbounded** (Google Fonts, кириллица) |
| Основной текст | **Cygre** — геометрический гротеск | **Manrope** (Google Fonts, кириллица) |
| Углы | 0–2px, кнопки почти прямоугольные | `--radius: 2px` |
| Тени | нет | нет — только тонкие линии |

**Настроение:** современная классика. Минимализм, «редакционная» сетка из тонких чёрных линий, крупные широкие заголовки, один яркий акцент. Не «бархат и золото», а строгий бутик.

**Как перенесли:** карточка спектакля повторяет сайт: постер, «штамп» с датой `04/12`, название заглавными, бордовая кнопка во всю ширину. Нижнее меню разлиновано так же, как верхнее меню сайта.

**Светлая и тёмная тема Telegram** (`src/styles/tokens.css`):
- **Светлая:** белый фон Telegram заменяем фирменным кремовым — так узнаётся бренд.
- **Тёмная:** фон, текст и подсказки берём из темы Telegram (`--tg-theme-bg-color`, `--tg-theme-text-color`, `--tg-theme-hint-color`), чтобы приложение не «светилось» в ночном режиме. Бордовый остаётся, но чуть светлее (`#B92E44`), а для акцентного текста отдельный `#E8707F` (контраст ≥ 4.5:1).
- Тема переключается сама по событию `themeChanged`. Шапку Telegram красим в цвет фона (`setHeaderColor`), чтобы не было «шва».

## 2. Навигация: почему нижняя панель, а не Sidebar

Mini App открывается на телефоне в окне шириной 360–430 px. Sidebar либо съест ширину, либо спрячется за «бургер», а это лишний тап. Нижние вкладки привычны пользователям Telegram и iOS и находятся в зоне большого пальца. На экранах покупки панель скрыта, чтобы не отвлекать: там работает системная кнопка «Назад» Telegram.

Вкладки: **Афиша · О театре · Новости · Билеты**.

## 3. Структура

```
frontend/
├── index.html               SDK Telegram + шрифты
├── vite.config.ts           прокси /api → backend, домены туннелей
├── .env.example             все настройки
└── src/
    ├── main.tsx             старт: initTelegram() + deep link + роутер
    ├── App.tsx              карта экранов
    ├── config.ts            переменные окружения
    ├── api/                 client.ts (fetch + X-Telegram-Init-Data), types.ts, mocks.ts
    ├── telegram/            webapp.ts (обёртка WebApp), deeplink.ts (startapp → маршрут)
    ├── hooks/               useAsync (загрузка/ошибка/данные), useGoBack
    ├── utils/               format.ts (даты по МСК, цены), shows.ts (категории, бейджи), links.ts (UTM, share)
    ├── data/                theatre.ts (контакты, проезд, правила), news.ts
    ├── styles/              tokens.css (бренд + темы), global.css
    ├── components/
    │   ├── Layout/          каркас + BackButton Telegram
    │   ├── BottomNav/       нижние вкладки
    │   ├── ShowCard/        карточка в афише + скелетон
    │   ├── ShowDetails/     страница спектакля + скелетон
    │   ├── BookingForm/     дата → категория → количество → итог
    │   ├── PaymentMethods/  карта / СБП / SberPay / T-Pay (визуально)
    │   └── ui/              Button, Chips, Badges, Icon, PageHeader, Skeleton/Error/Empty
    └── pages/
        ├── AfishaPage, ShowPage, BookingPage, PaymentPage
        ├── AboutPage, NewsPage, TicketsPage, NotFoundPage
        └── admin/           AdminPage, ShowForm, PerformanceManager
```

## 4. Экраны и ссылки

| Адрес | Экран |
|---|---|
| `/` | Афиша. Фильтры по месяцам и «Детям» строятся из данных |
| `/show/:id` | Спектакль: постер, описание, жанр/возраст/длительность, режиссёр, состав, сеансы |
| `/booking/:id?perf=` | Выбор сеанса, категории (Партер/Амфитеатр/Балкон) и количества, итог |
| `/payment/:id?perf=&cat=&qty=` | Сводка, способы оплаты, кнопка «Оплатить» → `openLink(ticket_url)` |
| `/about` | О театре, адрес, карта, как добраться от метро, телефоны, правила (именные билеты, возврат) |
| `/news` | Новости (пока локальные данные) |
| `/tickets` | «Мои билеты» (заглушка: билеты приходят на e-mail) + вход в админку для сотрудников |
| `/admin` | Кабинет: спектакли, сеансы, ссылки для постов |

**Deep links** (`startapp=`):
- `show_42` → страница спектакля 42
- `book_42` → сразу выбор билетов (для кнопки «Купить» в посте)
- `admin` → кабинет
- без параметра → Афиша

Категории цен строятся из `min_price` / `max_price` сеанса. Конкретные кресла и итоговую сумму зритель подтверждает в билетной системе. К ссылке оплаты добавляются UTM-метки `utm_source=telegram&utm_medium=miniapp&utm_campaign=show_ID`: по ним театр увидит в отчётах Яндекс Афиши продажи из Telegram (критерий оценки №1). Если у сеанса пустой `ticket_url`, ведём на общую страницу театра в билетной системе (`VITE_TICKETS_FALLBACK_URL`).

## 5. Запуск локально

Нужны Node.js 18+ и Python 3.10+.

```bash
# Терминал 1 — backend
cd backend
python -m venv venv && source venv/bin/activate      # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env          # DEV_MODE=true, ADMIN_IDS=111111
uvicorn app.main:app --reload # http://localhost:8000/docs

# Терминал 2 — frontend
cd frontend
npm install
cp .env.example .env
npm run dev                   # http://localhost:5173
```

Vite проксирует `/api/*` на `localhost:8000`, поэтому `VITE_API_URL` оставляем пустым.

Проверка в обычном браузере:
- `http://localhost:5173/?startapp=show_2` — deep link
- `http://localhost:5173/admin` — кабинет (вход по `VITE_DEV_TELEGRAM_ID`, если на backend `DEV_MODE=true`)

**Без backend** (показать дизайн): в `frontend/.env` поставьте `VITE_USE_MOCKS=true`.

Команды: `npm run typecheck` · `npm run build` (папка `dist/`) · `npm run preview`.

## 6. Подключение к боту

Telegram открывает Mini App только по **HTTPS**, поэтому для локальной разработки нужен туннель.

1. **Туннель на фронт** (бэк доступен через прокси Vite, второй туннель не нужен):
   ```bash
   cloudflared tunnel --url http://localhost:5173   # → https://xxxx.trycloudflare.com
   # или: ngrok http 5173                           # → https://xxxx.ngrok-free.app
   ```
2. **Бот:** в @BotFather `/newbot` → токен и имя бота впишите в `backend/.env` (`BOT_TOKEN`, `BOT_USERNAME`) и `frontend/.env` (`VITE_BOT_USERNAME`).
3. **Mini App:** в @BotFather `/newapp` → выберите бота → название, описание, картинка 640×360 → **URL = адрес туннеля** → **short name = `app`**. Получится ссылка `https://t.me/<бот>/app`.
4. (Необязательно) `/mybots` → бот → Bot Settings → **Menu Button** → тот же URL: кнопка открытия приложения появится в чате с ботом.
5. **Доступ в админку:** запустите `python bot.py`, отправьте боту `/whoami`, впишите свой ID в `ADMIN_IDS` в `backend/.env` и перезапустите backend.
6. **Проверка:** откройте в Telegram `https://t.me/<бот>/app?startapp=show_1`. Должна сразу открыться страница спектакля.

У бесплатного туннеля cloudflared адрес меняется при каждом запуске. Тогда обновите URL в @BotFather (`/myapps` → Edit Web App URL).

## 7. Деплой на сервер

```bash
cd frontend && npm ci && npm run build   # статика в dist/
```

Пример nginx (фронт и API на одном домене):

```nginx
server {
  server_name app.example.ru;
  root /var/www/pokrovka/dist;

  location /api/ { proxy_pass http://127.0.0.1:8000; }
  location /     { try_files $uri /index.html; }   # SPA: любые пути → index.html
}
```

Если API на другом домене, соберите с `VITE_API_URL=https://api.example.ru` и укажите домен фронта в `FRONTEND_URL` на backend (CORS).

## 8. Что изменено по сравнению с прошлой версией фронта

- **Оплата по ТЗ:** убраны фейковая схема зала, форма «имя/телефон/e-mail» и «билет оформлен» с выдуманным QR. Теперь «Оплатить» открывает `ticket_url` через `Telegram.WebApp.openLink` (без iframe).
- **Бренд:** цвета и шрифты взяты с сайта, вместо придуманной палитры. Добавлена тёмная тема из темы Telegram.
- **Telegram API:** `ready()`, `expand()`, системная кнопка «Назад», вибро-отклик, цвет шапки, запрет случайного закрытия свайпом.
- **Deep link** обрабатывается до первого рендера (Афиша не мигает), «Назад» после deep link ведёт в Афишу.
- **Новые разделы:** «О театре» (контакты, карта, проезд, правила), «Новости», «Мои билеты». Убраны пустые «Избранное» и «Профиль».
- **Скелетоны и ошибки** на всех экранах, кнопка «Повторить».
- **Админка:** исправлен баг с составом (уходил как массив строк вместо `{role, actor}`), добавлены все отметки (премьера, хит, мировая премьера, для семьи), статус сеанса, проверка цен и ссылок, подтверждение удаления, **копирование ссылки для поста** `?startapp=show_ID`.
- Время всегда показывается по Москве, даже если телефон в другом часовом поясе.
- UTM-метки на ссылках покупки.
- Режим демо-данных `VITE_USE_MOCKS`.

## 9. Заметки для backend

- `GET /api/shows` → `next_date` / `price_from` считаются и по прошедшим сеансам. Стоит добавить условие «сеанс в будущем», иначе после даты сеанса в афише останется старая дата. На странице спектакля фронт прошедшие сеансы уже скрывает.
- Эндпоинты `/api/performances/{id}/select-seats`, `/api/orders`, `/api/performances/{id}` и демо-схема мест в `GET /api/shows/{id}` фронтом больше не используются: покупка идёт во внешней системе.
- Для новостей нет API: сейчас список в `src/data/news.ts`. Если появится `GET /api/news`, заменить источник в `NewsPage`.
