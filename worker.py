import os,threading,time,logging
import httpx
from database import conn,SLOTS
from collector import run
def periodic(stop):
    while not stop.is_set():
        try:
            with conn() as db:
                from maintenance import maintain
                maintain(db)
                last=db.execute("select max(created_at)>now()-interval '6 hours' recent from job where kind like 'shop:%'").fetchone()['recent']
            if not last:run(SLOTS,2)
        except Exception as e:logging.warning('Обновление каталога: %s',type(e).__name__)
        stop.wait(600)

def send_notifications(db, client, base):
    rows = db.execute("""select n.id,n.text,u.tg_chat_id from notification n
        join app_user u on n.user_id=u.id
        where n.tg_sent_at is null and u.tg_chat_id is not null
        and exists(select 1 from notification_rule r where r.user_id=u.id and r.kind=n.kind
            and r.to_telegram and (n.payload->'telegram_rule_ids') @> jsonb_build_array(r.id))
        and (u.quiet_from is null or not(case when u.quiet_from>u.quiet_to
            then (localtime>=u.quiet_from or localtime<u.quiet_to)
            else localtime>=u.quiet_from and localtime<u.quiet_to end))
        order by n.id limit 10 for update of n skip locked""").fetchall()
    for row in rows:
        result = client.post(base+'sendMessage',json={'chat_id':row['tg_chat_id'],'text':row['text']})
        if result.json().get('ok'):
            db.execute('update notification set tg_sent_at=now() where id=%s',(row['id'],))

def telegram(stop):
    key=os.getenv('TELEGRAM_BOT_TOKEN')
    if not key:return
    base='https://api.telegram.org/bot'+key+'/'
    with httpx.Client(timeout=12) as client:
        while not stop.is_set():
            try:
                with conn() as db:
                    row=db.execute('select offset_id from tg_cursor where id=1').fetchone()
                    result=client.get(base+'getUpdates',params={'offset':row['offset_id'] if row else 0,'timeout':3}).json()
                    for update in result.get('result',[]):
                        msg=update.get('message',{});parts=msg.get('text','').split()
                        if parts and msg.get('chat',{}).get('type')=='private':
                            code=parts[-1].upper()
                            r=db.execute('delete from telegram_link_code where code=%s and expires_at>now() returning user_id',(code,)).fetchone()
                            if r:db.execute('update app_user set tg_chat_id=%s,tg_username=%s,tg_linked_at=now() where id=%s',(msg['chat']['id'],msg['chat'].get('username'),r['user_id']))
                        db.execute('insert into tg_cursor values(1,%s) on conflict(id) do update set offset_id=excluded.offset_id',(update['update_id']+1,))
                    send_notifications(db, client, base)
            except Exception as e:logging.warning('Telegram: %s',type(e).__name__)
            stop.wait(3)
def start_worker():
    stop=threading.Event()
    from product_photos import photo_worker
    for fn in (periodic,telegram,photo_worker):
        threading.Thread(target=fn,args=(stop,),daemon=True).start()
    return stop
