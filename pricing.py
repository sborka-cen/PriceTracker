import re

from database import SLOTS
from fastapi import HTTPException
from psycopg.types.json import Jsonb
LABEL=dict(zip(SLOTS,['Процессор','Видеокарта','Материнская плата','Память','Накопитель','Блок питания','Корпус','Кулер']))
def required(row):
    if not row:raise HTTPException(404,'Не найдено')
    return row
def owner(db, uid, bid, *, for_update=False):
    query = 'select * from build where id=%s and user_id=%s'
    if for_update:
        query += ' for update'
    return required(db.execute(query, (bid, uid)).fetchone())
def model(db,mid):
    m=required(db.execute('select * from model where id=%s',(mid,)).fetchone())
    offers=db.execute("""select s.name shop,o.url,o.price,o.in_stock,o.checked_at updated_at,coalesce(p.origin,'магазин') origin from shop_offer o join shop s on s.id=o.shop_id left join price_origin p on p.offer_id=o.id where o.model_id=%s order by o.price nulls last""",(mid,)).fetchall()
    best=next((x for x in offers if x['origin']=='магазин' and x['in_stock'] and x['price']),None) or next((x for x in offers if x['in_stock'] and x['price']),None)
    used=db.execute("""select round(percentile_cont(0.5) within group(order by price))::int median,min(price) min,max(price) max,count(*)::int count,max(last_seen_at) updated_at from listing where model_id=%s and city_id=1 and condition='used' and is_shop is false and not reserved and status='active' and last_seen_at>now()-interval '14 days'""",(mid,)).fetchone()
    if used['count']<3:used['median']=None
    return dict(**m,offers=offers,best_new=best,used=used,price_from=best['price'] if best else None,used_median=used['median'])
def slot_checks(models, slot):
    return [issue for issue in issues(models) if slot in issue['slots']]


def blocks_selection(issue):
    return issue['level'] == 'error' or issue['slots'] == ['cpu', 'motherboard']


def form_factor(value):
    normalized = re.sub(r'[\s_-]+', '', value).upper()
    return {'MINIITX': 'ITX', 'MICROATX': 'MATX'}.get(normalized, normalized)


def notification_payload(rules):
    return Jsonb({'telegram_rule_ids': [rule['id'] for rule in rules if rule['to_telegram']]})


def issues(models):
    s={k:v['specs'] for k,v in models.items() if v}
    out=[]
    def pair(a,ak,b,bk,check,msg):
        if a not in s or b not in s:return
        x=s[a].get(ak);y=s[b].get(bk)
        if x is None or y is None:out.append(dict(level='warning',slots=[a,b],text=f'{LABEL[a]} / {LABEL[b]}: характеристики не заполнены'))
        elif not check(x,y):out.append(dict(level='error',slots=[a,b],text=msg+f' ({x} / {y})'))
    pair('cpu','socket','motherboard','socket',lambda a,b:a==b,'Разные сокеты')
    pair('ram','memory','motherboard','memory',lambda a,b:a==b,'Разные типы памяти')
    pair('motherboard','form','case','forms',lambda a,b:form_factor(a) in {form_factor(f) for f in b},'Форм-фактор платы не поддерживается')
    pair('gpu','length','case','length',lambda a,b:a<=b,'Видеокарта длиннее допустимого')
    pair('cooler','height','case','height',lambda a,b:a<=b,'Кулер не помещается по высоте')
    pair('cpu','socket','cooler','sockets',lambda a,b:a in b,'Кулер не поддерживает сокет')
    if all(s.get(k,{}).get(v) for k,v in [('cpu','tdp'),('gpu','tdp'),('psu','watts')]) and s['psu']['watts']<(s['cpu']['tdp']+s['gpu']['tdp']+70)*1.25:
        out.append(dict(level='warning',slots=['cpu','gpu','psu'],text='Мощность БП ниже оценки с запасом 25%'))
    return out
def build(db,uid,bid):
    b=owner(db,uid,bid);slots=[];models={};lines=[];dates=[]
    for r in db.execute("""select bs.*,(select count(*) from build_slot_search ss where ss.build_id=bs.build_id and ss.slot=bs.slot) searches_count,(select count(*) from tracked_listing t where t.build_id=bs.build_id and t.slot=bs.slot) tracked_count from build_slot bs where build_id=%s order by slot""",(bid,)):
        m=model(db,r['model_id']) if r['model_id'] else None
        new=m['best_new'] if m else None;used=m['used'] if m else None
        prices={'new':new['price'] if new else None,'used':used['median'] if used else None}
        avail=[k for k in prices if prices[k] is not None]
        choice=(min(avail,key=prices.get) if avail else None) if r['source']=='auto' else r['source']
        where=(new['shop'] if new else '') if choice=='new' else 'Авито'
        if m:
            models[r['slot']]=m
            lines.append(dict(slot=r['slot'],model_name=m['name'],chosen=choice,where=where,price=prices.get(choice),new=prices['new']))
            if choice=='new' and new:dates.append(new['updated_at'])
            if choice=='used' and used['updated_at']:dates.append(used['updated_at'])
        slots.append(dict(**r,model=m,chosen=choice,best_new=new,used=used,compat=None))
    problems=issues(models)
    for r in slots:
        pr=[p['level'] for p in problems if r['slot'] in p['slots']]
        r['compat']='error' if 'error' in pr else 'warning' if pr else 'ok' if r['model'] else None
    def total(k):return sum(i[k] for i in lines) if lines and all(i[k] is not None for i in lines) else None
    n=total('new');v=total('price');saving=n-v if n is not None and v is not None else None
    contains_example_prices = any(s['best_new'] and s['best_new']['origin']=='пример каталога' for s in slots)
    estimate=b['name']+'\n'+'\n'.join(f"{LABEL[i['slot']]}: {i['model_name']} — {i['price'] if i['price'] is not None else 'нет цены'} · {i['where']}" for i in lines)+'\nИтого: '+(str(v)+' ₽' if v is not None else 'нет полной цены')
    if contains_example_prices:
        estimate += '\nВ сравнении есть демонстрационные цены.'
    old=db.execute("select total_best from build_daily where build_id=%s and day<=current_date-7 order by day desc limit 1",(bid,)).fetchone()
    return dict(**b,slots=slots,compat_issues=problems,filled_slots=len(lines),total_new=n,total_best=v,savings=saving,savings_pct=round(100*saving/n,1) if n and saving is not None else None,lines=lines,estimate_text=estimate,oldest_data_at=min(dates,default=None),change_7d=v-old['total_best'] if old and old['total_best'] is not None and v is not None else None,contains_example_prices=contains_example_prices)
def snapshot(db,b,reason):
    old=db.execute('select total_best,confirmed_total_best from build_daily where build_id=%s order by day desc limit 1',(b['id'],)).fetchone()
    v=b['total_best'];prev=old['total_best'] if old else None;delta=v-prev if prev is not None and v is not None else None
    uses_example_price = any(
        slot['chosen'] == 'new' and slot['best_new'] and slot['best_new']['origin'] == 'пример каталога'
        for slot in b['slots']
    )
    confirmed_total = None if uses_example_price else v
    db.execute('''insert into build_daily(build_id,day,total_new,total_best,confirmed_total_best)
        values(%s,current_date,%s,%s,%s) on conflict(build_id,day) do update
        set total_new=excluded.total_new,total_best=excluded.total_best,
            confirmed_total_best=excluded.confirmed_total_best''',
        (b['id'],b['total_new'],v,confirmed_total))
    db.execute('insert into price_event(build_id,label,delta) values(%s,%s,%s)',(b['id'],reason,delta))
    previous_confirmed_total = old['confirmed_total_best'] if old else None
    if reason=='Обновление цен' and previous_confirmed_total is not None and confirmed_total is not None and confirmed_total < previous_confirmed_total:
        decrease = previous_confirmed_total - confirmed_total
        rules=db.execute("select * from notification_rule where user_id=%s and kind='build_cheaper' and is_enabled and (build_id is null or build_id=%s)",(b['user_id'],b['id'])).fetchall()
        matched = [r for r in rules if decrease>=int(r['threshold_rub'] or 1) and (decrease*100/previous_confirmed_total)>=float(r['threshold_pct'] or 0)]
        if matched:
            db.execute("insert into notification(user_id,kind,text,build_id,payload) values(%s,'build_cheaper',%s,%s,%s)",(b['user_id'],f"{b['name']}: дешевле на {decrease} ₽",b['id'],notification_payload(matched)))
def refresh_model(db,mid):
    m=model(db,mid);u=m['used']
    confirmed_new = m['price_from'] if m['best_new'] and m['best_new']['origin']=='магазин' else None
    db.execute("""insert into model_price_daily values(%s,1,current_date,%s,%s,%s,%s,%s) on conflict(model_id,city_id,day) do update set new_min=excluded.new_min,used_median=excluded.used_median,used_min=excluded.used_min,used_max=excluded.used_max,used_count=excluded.used_count""",(mid,confirmed_new,u['median'],u['min'],u['max'],u['count']))
    for r in db.execute('select b.id,b.user_id from build b join build_slot s on s.build_id=b.id where s.model_id=%s order by b.id for update of b',(mid,)).fetchall():
        snapshot(db,build(db,r['user_id'],r['id']),'Обновление цен')
    from maintenance import below_market
    below_market(db,mid)
    vals=[v for v in [confirmed_new,m['used_median']] if v is not None]
    if vals:
        for r in db.execute("select * from notification_rule where scope='model' and model_id=%s and kind='target_reached' and is_enabled and target_price>=%s for update",(mid,min(vals))).fetchall():
            db.execute("insert into notification(user_id,kind,text,model_id,payload) values(%s,'target_reached',%s,%s,%s)",(r['user_id'],f"{m['name']}: достигнута цена {min(vals)} ₽",mid,notification_payload([r])))
            db.execute('update notification_rule set is_enabled=false where id=%s',(r['id'],))
