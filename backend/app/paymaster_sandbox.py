"""PayMaster TEST only, optional ASGI entry point: app.paymaster_sandbox:app.
Never use for live inventory or live payments. No admin restriction on purchasers.

Round 8 (on top of the module supplied by the project owner; the original behaviour and safeguards are kept):
customer data from Telegram's native payment form (name / email / phone), human-readable titles, order numbers, tickets with
unique ids issued exactly once, e-mail delivery with honest status and retries, bot confirmation, promo codes (server-side),
reconciliation checks. Customer data is never logged.
"""
import asyncio
import json
import logging
import os
import re
import time
import uuid
from contextlib import asynccontextmanager, suppress
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, Header, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import config, promos, ticketing
from .auth import parse_user, require_admin
from .database import db
from .main import app
from .telegram_api import call as tg_call
from .timeutil import try_parse_dt

log = logging.getLogger('test_payments')
router = APIRouter(prefix='/api', tags=['PayMaster TEST'])
TOKEN = os.getenv('PAYMASTER_TEST_TOKEN', '').strip()
TEST_BOT = os.getenv('PAYMASTER_TEST_BOT_USERNAME', 'pokrovka_test_bot').strip().lower()
REF = Path(__file__).resolve().parents[2] / 'frontend/src/dev/hall-reference.json'
READY = False
MAX_EMAIL_ATTEMPTS = 6
BACKOFF = [60, 300, 1800, 7200, 21600]  # секунды между повторами отправки письма
HOLD = ('creating', 'awaiting_payment', 'checkout')


def guard():
    if not READY or not re.fullmatch(r'\d+:TEST:[A-Za-z0-9_-]+', TOKEN):
        raise HTTPException(503, 'Тестовая оплата не запущена')


def user(x_telegram_init_data: str = Header(default='')):
    guard()
    return parse_user(x_telegram_init_data).id


NEW_COLUMNS = {
    'title': 'TEXT', 'starts_at': 'TEXT', 'subtotal': 'INTEGER', 'discount': 'INTEGER DEFAULT 0', 'promo_code': 'TEXT',
    'customer_name': 'TEXT', 'customer_email': 'TEXT', 'customer_phone': 'TEXT',
    'tickets_json': 'TEXT', 'confirmed_at': 'INTEGER',
    'email_status': "TEXT DEFAULT 'pending'", 'email_attempts': 'INTEGER DEFAULT 0', 'email_next': 'INTEGER',
    'tg_status': "TEXT DEFAULT 'pending'",
}


def init_orders():
    with db() as c:
        c.executescript('''
        CREATE TABLE IF NOT EXISTS pm_test_orders (
            id TEXT PRIMARY KEY, uid INTEGER NOT NULL, perf INTEGER NOT NULL,
            idem TEXT NOT NULL, seats TEXT NOT NULL, total INTEGER NOT NULL,
            status TEXT NOT NULL, expires INTEGER NOT NULL, invoice TEXT,
            precheck TEXT, charge TEXT UNIQUE, provider_charge TEXT
        );
        CREATE INDEX IF NOT EXISTS pm_test_perf_idx ON pm_test_orders(perf,status);
        CREATE INDEX IF NOT EXISTS pm_test_user_idx ON pm_test_orders(uid,idem);
        ''')
        have = {r['name'] for r in c.execute('PRAGMA table_info(pm_test_orders)')}
        for col, decl in NEW_COLUMNS.items():  # заказы, созданные прежней версией модуля, сохраняются
            if col not in have:
                c.execute(f'ALTER TABLE pm_test_orders ADD COLUMN {col} {decl}')


def sector_titles(layout):
    total, seen, out = {}, {}, {}
    for s in layout['sectors']:
        total[s['label_ru']] = total.get(s['label_ru'], 0) + 1
    for s in layout['sectors']:
        seen[s['label_ru']] = seen.get(s['label_ru'], 0) + 1
        out[s['id']] = f"{s['label_ru']} · {seen[s['label_ru']]}" if total[s['label_ru']] > 1 else s['label_ru']
    return out


def reference():
    r = json.loads(REF.read_text(encoding='utf-8'))
    layout = {k: r[k] for k in ('schema_version','stage','exit','obstacles','sectors')}
    titles = sector_titles(layout)
    seats = {}
    for s in layout['sectors']:
        for k, x in enumerate(s['seats'], 1):
            sid = x['id']
            # Подпись места для билета: понятная человеку. Номер места — порядковый в секторе тестового зала
            # (в схеме-образце официальной нумерации нет).
            seats[sid] = {'price_minor': int(x.pop('reference_price_rub')) * 100,
                          'status': 'taken' if x.pop('reference_unavailable') else 'free',
                          'label': f"{titles[s['id']]}, место {k}"}
            x['label'] = f'место {k}'
    return layout, seats


def expire(c):
    c.execute("UPDATE pm_test_orders SET status='expired' WHERE status IN ('creating','awaiting_payment','checkout') AND expires<=?", (int(time.time()),))


def performance(c, pid):
    p = c.execute('SELECT p.*,s.title FROM performances p JOIN shows s ON s.id=p.show_id WHERE p.id=? AND s.is_active=1', (pid,)).fetchone()
    start = try_parse_dt(p['starts_at']) if p else None
    if not p or p['status'] != 'on_sale' or not start or start <= datetime.now(timezone.utc):
        raise HTTPException(404, 'Сеанс недоступен')
    return p


def inventory(c, pid, exclude=None):
    _, seats = reference()
    for row in c.execute("SELECT id,seats,status FROM pm_test_orders WHERE perf=? AND status IN ('creating','awaiting_payment','checkout','confirmed')", (pid,)):
        if row['id'] == exclude:
            continue
        for x in json.loads(row['seats']):
            if x['id'] in seats:
                seats[x['id']]['status'] = 'taken' if row['status']=='confirmed' else 'held'
    return seats


def get_order(c, oid):
    return c.execute('SELECT rowid AS rid, * FROM pm_test_orders WHERE id=?', (oid,)).fetchone()


def number(row):
    return f"PT-{row['rid']:06d}"


def support():
    return {k: v for k, v in {'phone': config.SUPPORT_PHONE, 'email': config.SUPPORT_EMAIL, 'address': config.VENUE_ADDRESS}.items() if v}


def response(row):
    d = {'order_id': row['id'], 'number': number(row), 'status': 'awaiting_payment' if row['status'] in ('creating','checkout') else row['status'],
         'currency': 'RUB', 'total_minor': row['total'], 'test_mode': True,
         'title': row['title'], 'starts_at': row['starts_at'],
         'expires_at': datetime.fromtimestamp(row['expires'],timezone.utc).isoformat(), 'invoice_url': row['invoice']}
    if row['status']=='confirmed':
        tickets = json.loads(row['tickets_json'] or '[]')
        d['tickets'] = tickets
        d['tickets_count'] = len(tickets)
        d['customer_email'] = row['customer_email']  # только владельцу заказа (эндпоинт проверяет uid)
        d['delivery'] = {'email': row['email_status'], 'telegram': row['tg_status']}
        d['support'] = support()
    return d


def api_sync(method, payload, timeout=15):
    # Never log exceptions containing the bot token or the invoice link.
    return tg_call(method, payload, timeout)


async def bot(method, payload, timeout=15):
    return await asyncio.to_thread(api_sync, method, payload, timeout)


# ---------- данные покупателя (из нативной формы оплаты Telegram) ----------
def parse_customer(info):
    """order_info из pre_checkout_query / successful_payment → (данные, None) или (None, причина). Содержимое не логируем."""
    info = info or {}
    name = re.sub(r'[\x00-\x1f\x7f]', '', str(info.get('name') or '')).strip()
    email = str(info.get('email') or '').strip()
    phone = re.sub(r'[^\d+]', '', str(info.get('phone_number') or ''))
    digits = re.sub(r'\D', '', phone)
    if not 2 <= len(name) <= 100:
        return None, 'Укажите имя и фамилию.'
    if len(email) > 254 or not ticketing.EMAIL_RE.fullmatch(email):
        return None, 'Проверьте адрес электронной почты.'
    if not 10 <= len(digits) <= 15:
        return None, 'Проверьте номер телефона.'
    return {'name': name, 'email': email, 'phone': phone}, None


@router.get('/performances/{pid}/hall')
def hall(pid: int, uid: int = Depends(user)):
    with db() as c:
        performance(c,pid)
    return reference()[0]


@router.get('/performances/{pid}/seats')
def seats(pid: int, uid: int = Depends(user)):
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        expire(c)
        performance(c,pid)
        data = inventory(c,pid)
    return {'source':'fixture','currency':'RUB','seats':data}


class OrderIn(BaseModel):
    seat_ids: list[str] = Field(min_length=1,max_length=6)
    idempotency_key: str = Field(min_length=8,max_length=128)
    promo_code: str | None = Field(None, max_length=40)


class QuoteIn(BaseModel):
    seat_ids: list[str] = Field(min_length=1,max_length=6)
    code: str = Field(min_length=1, max_length=40)


_quote_hits: dict[int, list[float]] = {}


@router.post('/performances/{pid}/promo/quote')
def promo_quote(pid: int, body: QuoteIn, uid: int = Depends(user)):
    """Проверка промокода сервером для выбранных мест. Ничего не резервирует и не списывает использование."""
    now = time.time()
    hits = [t for t in _quote_hits.get(uid, []) if now - t < 60]
    if len(hits) >= 10:
        raise HTTPException(429, 'Слишком много попыток')
    _quote_hits[uid] = hits + [now]
    if len(set(body.seat_ids)) != len(body.seat_ids):
        raise HTTPException(422, 'Некорректные места')
    with db() as c:
        p = performance(c, pid)
        data = inventory(c, pid)
        if any(x not in data or data[x]['status'] != 'free' for x in body.seat_ids):
            raise HTTPException(409, 'Некоторые места недоступны')
        subtotal = sum(data[x]['price_minor'] for x in body.seat_ids)
        r = promos.evaluate(c, body.code, p['show_id'], subtotal, uid)
    return {'code': r['code'], 'valid': r['valid'], 'message': r['message'], 'subtotal_minor': subtotal,
            'discount_minor': r['discount_minor'], 'total_minor': subtotal - r['discount_minor'], 'currency': 'RUB'}


@router.post('/performances/{pid}/orders', status_code=201)
async def order(pid: int, body: OrderIn, uid: int = Depends(user)):
    if len(set(body.seat_ids)) != len(body.seat_ids):
        raise HTTPException(422,'Некорректные места')
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        expire(c)
        p = performance(c,pid)
        old = c.execute('SELECT rowid AS rid, * FROM pm_test_orders WHERE uid=? AND idem=? ORDER BY rowid DESC LIMIT 1',(uid,body.idempotency_key)).fetchone()
        if old:
            if old['perf'] != pid or sorted(x['id'] for x in json.loads(old['seats'])) != sorted(body.seat_ids):
                raise HTTPException(409,'Ключ заказа уже использован')
            if old['status']=='awaiting_payment' and old['invoice']:
                return response(old)
            if old['status'] in ('creating','checkout','confirmed'):
                raise HTTPException(503,'Заказ уже обрабатывается')
        data = inventory(c,pid)
        if any(x not in data for x in body.seat_ids):
            raise HTTPException(422,'Неизвестное место')
        unavailable = [x for x in body.seat_ids if data[x]['status']!='free']
        if unavailable:
            return JSONResponse(status_code=409,content={'detail':'seats_unavailable','unavailable_seat_ids':unavailable})
        items = [{'id':x,'price_minor':data[x]['price_minor'],'label':data[x]['label']} for x in body.seat_ids]
        subtotal = sum(x['price_minor'] for x in items)
        discount, code = 0, None
        if body.promo_code and body.promo_code.strip():
            r = promos.evaluate(c, body.promo_code, p['show_id'], subtotal, uid)
            if not r['valid']:
                raise HTTPException(422, r['message'])
            discount, code = r['discount_minor'], r['code']
        total = subtotal - discount
        oid = 'test_'+uuid.uuid4().hex
        c.execute('INSERT INTO pm_test_orders(id,uid,perf,idem,seats,total,status,expires,title,starts_at,subtotal,discount,promo_code) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
                  (oid,uid,pid,body.idempotency_key,json.dumps(items,ensure_ascii=False),total,'creating',int(time.time())+600,p['title'],p['starts_at'],subtotal,discount,code))
        title = p['title'][:32]
        description = f"{ticketing.ru_when(p['starts_at'])}. Электронные билеты. Демонстрационная покупка: билеты недействительны для входа."[:255]
        prices = [{'label':'Билеты','amount':subtotal}] + ([{'label':'Скидка','amount':-discount}] if discount else [])
    try:
        url = await bot('createInvoiceLink',{'title':title,'description':description, 'payload':oid,'provider_token':TOKEN,'currency':'RUB','prices':prices,
                                             # данные для доставки билетов собирает нативная форма Telegram: имя, почта, телефон; адрес доставки не нужен
                                             'need_name':True,'need_email':True,'need_phone_number':True,
                                             'send_email_to_provider':False,'send_phone_number_to_provider':False,'need_shipping_address':False,'is_flexible':False})
        if not isinstance(url,str) or not re.fullmatch(r'https://t\.me/\$[A-Za-z0-9_-]+',url):
            raise RuntimeError('Invalid invoice link')
    except Exception:
        with db() as c:
            c.execute("UPDATE pm_test_orders SET status='failed' WHERE id=? AND status='creating'",(oid,))
        log.warning('Test invoice creation failed; check provider setup')
        raise HTTPException(503,'Не удалось создать счёт. Попробуйте позже.') from None
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        expire(c)
        updated = c.execute("UPDATE pm_test_orders SET status='awaiting_payment',invoice=? WHERE id=? AND status='creating'",(url,oid))
        if updated.rowcount!=1:
            raise HTTPException(409,'Заказ истёк')
        row = get_order(c, oid)
    log.info('order created id=%s total=%s items=%s discount=%s', oid, row['total'], len(items), discount)  # без персональных данных
    return response(row)


@router.get('/orders/{oid}')
def status(oid: str, uid: int = Depends(user)):
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        expire(c)
        r=get_order(c, oid)
        if not r or r['uid'] != uid:
            raise HTTPException(404,'Заказ не найден')
        return response(r)


@router.post('/orders/{oid}/cancel')
def cancel(oid: str, uid: int = Depends(user)):
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        r=c.execute('SELECT * FROM pm_test_orders WHERE id=? AND uid=?',(oid,uid)).fetchone()
        if not r:
            raise HTTPException(404,'Заказ не найден')
        # Do not release after pre-checkout approval; provider may be completing payment.
        c.execute("UPDATE pm_test_orders SET status='cancelled' WHERE id=? AND status IN ('creating','awaiting_payment')",(oid,))
    return {'ok':True}


@router.post('/admin/orders/{oid}/resend-email', dependencies=[Depends(require_admin)])
async def resend_email(oid: str):
    """Сотрудник просит повторить отправку билетов (после исправления почты/SMTP). Статус меняется только по реальному результату."""
    with db() as c:
        r = get_order(c, oid)
        if not r or r['status'] != 'confirmed':
            raise HTTPException(404, 'Оплаченный заказ не найден')
        c.execute("UPDATE pm_test_orders SET email_status='pending', email_attempts=0, email_next=NULL WHERE id=?", (oid,))
    await deliver_email(oid)
    with db() as c:
        return {'email_status': get_order(c, oid)['email_status']}


def matches(r, q, uid):
    return bool(r and r['uid']==uid and r['total']==q.get('total_amount') and q.get('currency')=='RUB')


async def precheckout(q):
    ok=False
    reason = 'Тестовый заказ недоступен. Выберите места заново.'
    if READY:
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            expire(c)
            r=c.execute('SELECT * FROM pm_test_orders WHERE id=?',(q.get('invoice_payload'),)).fetchone()
            if matches(r,q,q.get('from',{}).get('id')):
                customer, bad = parse_customer(q.get('order_info'))
                if bad:
                    reason = bad  # покупатель увидит причину в окне оплаты и поправит данные
                elif r['status']=='checkout' and r['precheck']==q['id']:
                    ok=True
                elif r['status']=='awaiting_payment':
                    try:
                        performance(c,r['perf'])
                        ok=True
                    except HTTPException:
                        pass
                    if ok:
                        c.execute("UPDATE pm_test_orders SET status='checkout',precheck=?,expires=?,customer_name=?,customer_email=?,customer_phone=? WHERE id=?",
                                  (q['id'],int(time.time())+1800,customer['name'],customer['email'],customer['phone'],r['id']))
    await bot('answerPreCheckoutQuery',{'pre_checkout_query_id':q['id'],'ok':ok,**({} if ok else {'error_message':reason})},timeout=6)


def successful(message):
    """Обрабатывает успешный платёж. Возвращает id заказа, если он подтверждён ИМЕННО сейчас (для запуска доставки), иначе None."""
    q=message['successful_payment']
    uid=message.get('from',{}).get('id')
    charge=q.get('telegram_payment_charge_id')
    if not charge:
        return None
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        r=c.execute('SELECT * FROM pm_test_orders WHERE id=?',(q.get('invoice_payload'),)).fetchone()
        if not matches(r,q,uid) or r['status']=='confirmed':
            return None
        if not r['precheck'] or r['status'] not in ('checkout','expired'):
            log.warning('Unmatched test payment; manual review needed')
            return None
        if c.execute('SELECT 1 FROM pm_test_orders WHERE charge=?',(charge,)).fetchone():
            return None
        expire(c)
        available=inventory(c,r['perf'],exclude=r['id'])
        items=json.loads(r['seats'])
        good=all(available.get(x['id'],{}).get('status')=='free' for x in items)
        # Сверка: итог заказа = сумма мест − скидка; платёж = итог заказа (matches выше). Расхождение не подтверждаем.
        if sum(x['price_minor'] for x in items) - (r['discount'] or 0) != r['total']:
            good=False
            log.error('Order total mismatch id=%s; no ticket issued, manual review needed', r['id'])
        customer, bad = parse_customer(q.get('order_info'))
        if bad:  # в успешном платеже данных нет/они неверны — берём сохранённые на предоплате
            customer = {'name': r['customer_name'] or '', 'email': r['customer_email'] or '', 'phone': r['customer_phone'] or ''}
        tickets=[{'id':'PTT-'+uuid.uuid4().hex[:12].upper(),'seat_id':x['id'],'seat_label':x['label'],'price_minor':x['price_minor']} for x in items] if good else None
        c.execute('UPDATE pm_test_orders SET status=?,charge=?,provider_charge=?,tickets_json=?,confirmed_at=?,customer_name=?,customer_email=?,customer_phone=?,email_status=?,tg_status=? WHERE id=?',
                  ('confirmed' if good else 'failed',charge,q.get('provider_payment_charge_id'),json.dumps(tickets,ensure_ascii=False) if tickets else None,int(time.time()) if good else None,
                   customer['name'],customer['email'],customer['phone'],'pending' if good else 'none','pending' if good else 'none',r['id']))
        if good and r['promo_code']:
            c.execute('UPDATE promos SET used_count=used_count+1 WHERE code=?',(r['promo_code'],))
        if not good:
            log.warning('Late test payment; no ticket issued, manual review needed')
            return None
        log.info('order confirmed id=%s tickets=%s total=%s', r['id'], len(tickets), r['total'])
        return r['id']


# ---------- доставка: письмо с билетами и сообщение в Telegram ----------
def order_for_delivery(c, oid):
    r = get_order(c, oid)
    return r, {'title': r['title'], 'starts_at': r['starts_at'], 'number': number(r), 'tickets': json.loads(r['tickets_json'] or '[]'),
               'customer_name': r['customer_name'], 'customer_email': r['customer_email'], 'test_mode': True, 'email_status': r['email_status']}


async def deliver_email(oid):
    with db() as c:
        r, o = order_for_delivery(c, oid)
        if r['status'] != 'confirmed' or r['email_status'] == 'sent':
            return
        if not ticketing.smtp_configured():
            c.execute("UPDATE pm_test_orders SET email_status='not_configured' WHERE id=?", (oid,))
            return
        if not o['customer_email'] or not ticketing.EMAIL_RE.fullmatch(o['customer_email']):
            c.execute("UPDATE pm_test_orders SET email_status='no_email' WHERE id=?", (oid,))
            return
        attempts = (r['email_attempts'] or 0) + 1
        c.execute("UPDATE pm_test_orders SET email_attempts=? WHERE id=?", (attempts, oid))
    try:
        await asyncio.to_thread(ticketing.send_email, ticketing.build_email(o))
        new, nxt = 'sent', None
    except ticketing.MailError:
        new = 'failed' if attempts < MAX_EMAIL_ATTEMPTS else 'gave_up'
        nxt = int(time.time()) + BACKOFF[min(attempts - 1, len(BACKOFF) - 1)] if new == 'failed' else None
        log.warning('ticket e-mail delivery failed (attempt %s)', attempts)  # адрес не логируем
    with db() as c:
        c.execute("UPDATE pm_test_orders SET email_status=?, email_next=? WHERE id=?", (new, nxt, oid))


async def deliver(oid):
    await deliver_email(oid)
    with db() as c:
        r, o = order_for_delivery(c, oid)
        if r['status'] != 'confirmed' or r['tg_status'] == 'sent':
            return
        uid = r['uid']
    try:
        await bot('sendMessage', {'chat_id': uid, 'text': ticketing.telegram_text(o)}, timeout=10)
        st = 'sent'
    except RuntimeError:
        st = 'failed'
    with db() as c:
        c.execute("UPDATE pm_test_orders SET tg_status=? WHERE id=?", (st, oid))


async def retry_deliveries():
    """Периодически повторяет неудавшиеся отправки (письмо — с нарастающей паузой, до MAX_EMAIL_ATTEMPTS попыток)."""
    while True:
        await asyncio.sleep(30)
        try:
            with db() as c:
                due = [r['id'] for r in c.execute("SELECT id FROM pm_test_orders WHERE status='confirmed' AND email_status='failed' AND email_next<=?", (int(time.time()),))]
                tg = [r['id'] for r in c.execute("SELECT id FROM pm_test_orders WHERE status='confirmed' AND tg_status='failed'")]
            for oid in due + tg:
                await deliver(oid)
        except asyncio.CancelledError:
            raise
        except Exception:
            log.warning('delivery retry loop error')


_tasks: set = set()


def spawn(coro):
    t = asyncio.create_task(coro)
    _tasks.add(t)
    t.add_done_callback(_tasks.discard)


async def poll():
    global READY
    offset=None
    while True:
        try:
            args={'timeout':10,'allowed_updates':['pre_checkout_query','message']}
            if offset is not None:
                args['offset']=offset
            updates=await bot('getUpdates',args,timeout=15)
            READY=True
            for update in updates:
                if 'pre_checkout_query' in update:
                    try:
                        await precheckout(update['pre_checkout_query'])
                    except RuntimeError:
                        # Expired queries must not poison the queue forever. No ticket is issued here.
                        log.warning('Pre-checkout response failed or expired')
                if 'successful_payment' in update.get('message',{}):
                    oid = successful(update['message'])
                    if oid:
                        spawn(deliver(oid))
                offset=update['update_id']+1
        except asyncio.CancelledError:
            raise
        except Exception:
            READY=False
            log.warning('Payment polling unavailable; check bot network, webhook or competing poller')
            await asyncio.sleep(2)


original_lifespan=app.router.lifespan_context

@asynccontextmanager
async def lifespan(application):
    global READY
    if not re.fullmatch(r'\d+:TEST:[A-Za-z0-9_-]+',TOKEN):
        raise RuntimeError('Only a PayMaster TEST token is accepted')
    if config.DEV_MODE:
        raise RuntimeError('DEV_MODE must be false')
    reference()
    async with original_lifespan(application):
        init_orders()
        me=await bot('getMe',{})
        if me.get('username','').lower() != TEST_BOT:
            raise RuntimeError('Wrong bot: test bot required')
        info=await bot('getWebhookInfo',{})
        if info.get('url'):
            raise RuntimeError('Existing webhook detected; do not run two update consumers')
        # Verify polling works before making the payment routes available. Do not discard updates.
        await bot('getUpdates',{'timeout':0,'limit':1,'allowed_updates':['pre_checkout_query','message']})
        READY=True
        config.NATIVE_PURCHASING = True  # сеансы без ссылки оператора доступны к нативной покупке
        task=asyncio.create_task(poll())
        retry=asyncio.create_task(retry_deliveries())
        log.info('PayMaster TEST enabled for all authenticated Telegram users')
        if not ticketing.smtp_configured():
            log.warning('SMTP is not configured: ticket e-mails will NOT be sent (delivery status: not_configured)')
        try:
            yield
        finally:
            READY=False
            for t in (task, retry):
                t.cancel()
                with suppress(asyncio.CancelledError):
                    await t

if os.getenv('PAYMASTER_NO_AUTOINSTALL') != '1':  # тесты подключают router к собственному приложению
    app.include_router(router)
    app.router.lifespan_context=lifespan
