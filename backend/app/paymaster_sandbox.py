"""PayMaster TEST only, optional ASGI entry point: app.paymaster_sandbox:app.
Never use for live inventory or live payments. No admin restriction on purchasers.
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
from urllib.request import Request, urlopen

from fastapi import APIRouter, Depends, Header, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import config
from .auth import parse_user
from .database import db
from .main import app
from .timeutil import try_parse_dt

log = logging.getLogger('test_payments')
router = APIRouter(prefix='/api', tags=['PayMaster TEST'])
TOKEN = os.getenv('PAYMASTER_TEST_TOKEN', '').strip()
REF = Path(__file__).resolve().parents[2] / 'frontend/src/dev/hall-reference.json'
READY = False


def guard():
    if not READY or not re.fullmatch(r'\d+:TEST:[A-Za-z0-9_-]+', TOKEN):
        raise HTTPException(503, 'Тестовая оплата не запущена')


def user(x_telegram_init_data: str = Header(default='')):
    guard()
    return parse_user(x_telegram_init_data).id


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


def reference():
    r = json.loads(REF.read_text(encoding='utf-8'))
    layout = {k: r[k] for k in ('schema_version','stage','exit','obstacles','sectors')}
    seats = {}
    for s in layout['sectors']:
        for x in s['seats']:
            sid = x['id']
            seats[sid] = {'price_minor': int(x.pop('reference_price_rub')) * 100,
                          'status': 'taken' if x.pop('reference_unavailable') else 'free',
                          'label': f"Тест · {s['label_ru']} · {sid}"}
            x['label'] = seats[sid]['label']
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


def response(row):
    d = {'order_id': row['id'], 'status': 'awaiting_payment' if row['status'] in ('creating','checkout') else row['status'],
         'currency': 'RUB', 'total_minor': row['total'], 'test_mode': True,
         'expires_at': datetime.fromtimestamp(row['expires'],timezone.utc).isoformat(), 'invoice_url': row['invoice']}
    if row['status']=='confirmed':
        d['tickets'] = [{'id': f"TEST-{row['id']}-{i+1}", 'seat_id': x['id'], 'seat_label': x['label'], 'price_minor': x['price_minor']} for i,x in enumerate(json.loads(row['seats']))]
    return d


def api_sync(method, payload, timeout=15):
    # Never log exceptions containing the bot token or the invoice link.
    try:
        req = Request(f'https://api.telegram.org/bot{config.BOT_TOKEN}/{method}', data=json.dumps(payload).encode(), headers={'Content-Type':'application/json'})
        with urlopen(req,timeout=timeout) as r:
            d = json.load(r)
        if not d.get('ok'):
            raise RuntimeError('Bot API rejected request')
        return d['result']
    except Exception:
        raise RuntimeError(f'Telegram Bot API {method} failed') from None


async def bot(method, payload, timeout=15):
    return await asyncio.to_thread(api_sync, method, payload, timeout)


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
    promo_code: str | None = None


@router.post('/performances/{pid}/orders', status_code=201)
async def order(pid: int, body: OrderIn, uid: int = Depends(user)):
    if body.promo_code or len(set(body.seat_ids)) != len(body.seat_ids):
        raise HTTPException(422,'Некорректные места или промокод')
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        expire(c)
        p = performance(c,pid)
        old = c.execute('SELECT * FROM pm_test_orders WHERE uid=? AND idem=? ORDER BY rowid DESC LIMIT 1',(uid,body.idempotency_key)).fetchone()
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
        total = sum(x['price_minor'] for x in items)
        oid = 'test_'+uuid.uuid4().hex
        c.execute('INSERT INTO pm_test_orders(id,uid,perf,idem,seats,total,status,expires) VALUES(?,?,?,?,?,?,?,?)',(oid,uid,pid,body.idempotency_key,json.dumps(items,ensure_ascii=False),total,'creating',int(time.time())+600))
        title = ('ТЕСТ · '+p['title'])[:32]
    try:
        url = await bot('createInvoiceLink',{'title':title,'description':'Тестовый заказ. Билеты недействительны. Реальная оплата запрещена.', 'payload':oid,'provider_token':TOKEN,'currency':'RUB','prices':[{'label':'Тестовые билеты','amount':total}]})
        if not isinstance(url,str) or not re.fullmatch(r'https://t\.me/\$[A-Za-z0-9_-]+',url):
            raise RuntimeError('Invalid invoice link')
    except Exception:
        with db() as c:
            c.execute("UPDATE pm_test_orders SET status='failed' WHERE id=? AND status='creating'",(oid,))
        log.warning('Test invoice creation failed; check provider setup')
        raise HTTPException(503,'PayMaster TEST не создал счёт') from None
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        expire(c)
        updated = c.execute("UPDATE pm_test_orders SET status='awaiting_payment',invoice=? WHERE id=? AND status='creating'",(url,oid))
        if updated.rowcount!=1:
            raise HTTPException(409,'Заказ истёк')
        return response(c.execute('SELECT * FROM pm_test_orders WHERE id=?',(oid,)).fetchone())


@router.get('/orders/{oid}')
def status(oid: str, uid: int = Depends(user)):
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        expire(c)
        r=c.execute('SELECT * FROM pm_test_orders WHERE id=? AND uid=?',(oid,uid)).fetchone()
        if not r:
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


def matches(r, q, uid):
    return bool(r and r['uid']==uid and r['total']==q.get('total_amount') and q.get('currency')=='RUB')


async def precheckout(q):
    ok=False
    if READY:
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            expire(c)
            r=c.execute('SELECT * FROM pm_test_orders WHERE id=?',(q.get('invoice_payload'),)).fetchone()
            if matches(r,q,q.get('from',{}).get('id')):
                if r['status']=='checkout' and r['precheck']==q['id']:
                    ok=True
                elif r['status']=='awaiting_payment':
                    try:
                        performance(c,r['perf'])
                        ok=True
                    except HTTPException:
                        pass
                    if ok:
                        c.execute("UPDATE pm_test_orders SET status='checkout',precheck=?,expires=? WHERE id=?",(q['id'],int(time.time())+1800,r['id']))
    await bot('answerPreCheckoutQuery',{'pre_checkout_query_id':q['id'],'ok':ok,**({} if ok else {'error_message':'Тестовый заказ недоступен. Выберите места заново.'})},timeout=6)


def successful(message):
    q=message['successful_payment']
    uid=message.get('from',{}).get('id')
    charge=q.get('telegram_payment_charge_id')
    if not charge:
        return
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        r=c.execute('SELECT * FROM pm_test_orders WHERE id=?',(q.get('invoice_payload'),)).fetchone()
        if not matches(r,q,uid) or r['status']=='confirmed':
            return
        if not r['precheck'] or r['status'] not in ('checkout','expired'):
            log.warning('Unmatched test payment; manual review needed')
            return
        if c.execute('SELECT 1 FROM pm_test_orders WHERE charge=?',(charge,)).fetchone():
            return
        expire(c)
        available=inventory(c,r['perf'],exclude=r['id'])
        good=all(available.get(x['id'],{}).get('status')=='free' for x in json.loads(r['seats']))
        c.execute('UPDATE pm_test_orders SET status=?,charge=?,provider_charge=? WHERE id=?',('confirmed' if good else 'failed',charge,q.get('provider_payment_charge_id'),r['id']))
        if not good:
            log.warning('Late test payment; no ticket issued, manual review needed')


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
                    successful(update['message'])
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
        if me.get('username','').lower() != 'pokrovka_test_bot':
            raise RuntimeError('Wrong bot: test bot required')
        info=await bot('getWebhookInfo',{})
        if info.get('url'):
            raise RuntimeError('Existing webhook detected; do not run two update consumers')
        # Verify polling works before making the payment routes available. Do not discard updates.
        await bot('getUpdates',{'timeout':0,'limit':1,'allowed_updates':['pre_checkout_query','message']})
        READY=True
        task=asyncio.create_task(poll())
        log.info('PayMaster TEST enabled for all authenticated Telegram users')
        try:
            yield
        finally:
            READY=False
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task

app.include_router(router)
app.router.lifespan_context=lifespan
