import re,json
from urllib.parse import urlsplit,urlunsplit,parse_qsl,urlencode
from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder
from psycopg.types.json import Jsonb
from pricing import build,model,required,owner,refresh_model
from database import SLOTS
def bad(text):raise HTTPException(422,text)
def url(value,search=False):
    if not isinstance(value, str) or '\x00' in value:bad('Нужна HTTPS-ссылка на Авито')
    try:
        u=urlsplit(value)
    except ValueError:
        bad('Нужна HTTPS-ссылка на Авито')
    if u.scheme!='https' or u.netloc not in ('avito.ru','www.avito.ru','m.avito.ru'):bad('Нужна HTTPS-ссылка на Авито')
    args=sorted((k,v) for k,v in parse_qsl(u.query) if not k.startswith('utm_') and k not in ('context','p'))
    return urlunsplit(('https','www.avito.ru',u.path,urlencode(args) if search else '',''))
def slotcheck(db,uid,bid,slot):
    owner(db,uid,bid)
    if slot not in SLOTS:bad('Неизвестный слот')
def lock_search_owner(db, uid):
    db.execute('select id from app_user where id=%s for no key update', (uid,))

def check_search_limit(db, uid, additional):
    total = db.execute('select count(*) n from build_slot_search s join build b on b.id=s.build_id where b.user_id=%s', (uid,)).fetchone()['n']
    if total + additional > 30:
        bad('Достигнут лимит сохранённых поисков')

def searches(db,uid,bid,slot=None):
    owner(db,uid,bid)
    return db.execute("""select ss.*,s.norm_url as url,s.last_synced_at,s.pages_synced,'moskva' city,s.last_synced_by=%s synced_by_me,coalesce(s.last_synced_at>now()-interval '6 hours',false) is_fresh from build_slot_search ss join avito_search s on s.id=ss.search_id where ss.build_id=%s and (%s::text is null or ss.slot::text=%s) order by ss.id""",(uid,bid,slot,slot)).fetchall()
def scan(db,p):
    if p.get('source') not in ('avito','sborka-cen-userscript'):bad('Неизвестный формат выгрузки')
    source=url(p.get('searchUrl') or p.get('page'),True)
    arr=p.get('ads')
    if not isinstance(arr,list) or len(arr)>1000:bad('Ожидается список до 1000 объявлений')
    city = p.get('city')
    if city is not None and not isinstance(city, str):bad('Неверный формат города')
    models=db.execute('select id,name,slot,aliases from model').fetchall();ok=[];reject=[];seen=set()
    for a in arr:
        if not isinstance(a,dict):
            reject.append(dict(id='',reason='Ожидается объект объявления'));continue
        try:
            raw_id=a['id'];price=a['price'];title=a['title'];link=url(a['url'])
            if type(raw_id) is not int and (not isinstance(raw_id, str) or not re.fullmatch(r'[0-9]{1,19}', raw_id)):
                raise ValueError()
            id=int(raw_id)
            if not isinstance(title, str) or '\x00' in title:raise ValueError()
            title=title.strip()
            if id<=0 or id>=2**63 or type(price)!=int or not 100<=price<=1000000 or not title or id in seen:raise ValueError()
            seller=a.get('seller')
            if seller is not None and not isinstance(seller,dict):raise ValueError()
            for value in (a.get('snippet'), a.get('place'), (seller or {}).get('name')):
                if value is not None and (not isinstance(value, str) or '\x00' in value):raise ValueError()
            if a.get('is_shop') is not None and type(a['is_shop']) is not bool:raise ValueError()
            if 'reserved' in a and type(a['reserved']) is not bool:raise ValueError()
        except (ValueError,TypeError,KeyError,HTTPException):
            reject.append(dict(id=str(a.get('id','')),reason='Проверьте идентификатор, ссылку, цену и поля объявления'));continue
        seen.add(id);low=title.casefold()
        matches=[m for m in models if any(x.casefold() in low for x in [m['name'],*m['aliases']] if len(x)>3)]
        m=max(matches,key=lambda x:len(x['name']),default=None)
        ok.append(dict(ad={**a,'id':id,'url':link,'title':title[:500]},model=m,suggested_slot=m['slot'] if m else None))
    return dict(search_url=source,city=city or ('moskva' if urlsplit(source).path.split('/')[1:2]==['moskva'] else None),ads=ok,rejected=reject)
def ad_page(db,uid,where,args,sort,only_private,hide_on_order,hide_other_cities,only_below_market,limit,offset):
    rows=db.execute("""select l.*,exists(select 1 from tracked_listing t join build b on b.id=t.build_id where t.listing_id=l.id and b.user_id=%s) tracked from listing l where """+where,(uid,*args)).fetchall()
    medians={};out=[]
    for a in rows:
        mid=a['model_id']
        if mid and mid not in medians:medians[mid]=model(db,mid)['used_median']
        median=medians.get(mid);a['deviation_pct']=round((a['price']-median)*100/median,1) if median else None
        a['on_order']='под заказ' in (a['snippet'] or '').lower();a['other_city']=a['city_id']!=1
        if only_private and a['is_shop'] is not False or hide_on_order and a['on_order'] or hide_other_cities and a['other_city'] or only_below_market and (a['deviation_pct'] is None or a['deviation_pct']>=0):continue
        out.append(a)
    out.sort(key=lambda a:-a['last_seen_at'].timestamp() if sort in ('new','newest') else a['deviation_pct'] if sort in ('deviation','below_market') and a['deviation_pct'] is not None else a['price'])
    return dict(items=out[max(0,offset):max(0,offset)+max(1,min(500,limit))],total=len(out),median=next(iter(medians.values()),None))
def attach(api,U,DB):
    @api.get('/builds/{bid}/slots/{slot}/searches')
    def lists(bid:int,slot:str,uid=U,db=DB):return searches(db,uid,bid,slot)
    @api.post('/builds/{bid}/slots/{slot}/searches',status_code=201)
    def add(bid:int,slot:str,d:dict,uid=U,db=DB):
        slotcheck(db,uid,bid,slot);link=url(d.get('url'),True)
        lock_search_owner(db, uid)
        if len(searches(db,uid,bid,slot))>=5:bad('Достигнут лимит сохранённых поисков')
        check_search_limit(db, uid, 1)
        sid=db.execute('insert into avito_search(norm_url,city_id) values(%s,1) on conflict(norm_url) do update set norm_url=excluded.norm_url returning id',(link,)).fetchone()['id']
        r=db.execute('insert into build_slot_search(build_id,slot,search_id,label) values(%s,%s,%s,%s) returning id',(bid,slot,sid,str(d.get('label') or link)[:200])).fetchone()
        return next(x for x in searches(db,uid,bid,slot) if x['id']==r['id'])
    @api.patch('/slot-searches/{sid}')
    def rename(sid:int,d:dict,uid=U,db=DB):
        return required(db.execute('update build_slot_search s set label=%s from build b where s.build_id=b.id and b.user_id=%s and s.id=%s returning s.*',(str(d.get('label',''))[:200],uid,sid)).fetchone())
    @api.delete('/slot-searches/{sid}',status_code=204)
    def remove(sid:int,uid=U,db=DB):required(db.execute('delete from build_slot_search s using build b where s.build_id=b.id and b.user_id=%s and s.id=%s returning s.id',(uid,sid)).fetchone())
    @api.post('/avito/refresh-plan')
    def plan(d:dict,uid=U,db=DB):
        rows=searches(db,uid,d.get('build_id'),d.get('slot'));ids=d.get('search_ids')
        if ids:rows=[r for r in rows if r['search_id'] in ids]
        fresh=[];open_=[]
        for r in rows:(fresh if r['is_fresh'] and not d.get('force') else open_).append(r)
        return dict(fresh=fresh,to_open=open_,pages_per_search=db.execute('select avito_pages_per_search n from app_user where id=%s',(uid,)).fetchone()['n'])
    @api.post('/listings/import/preview')
    def preview(d:dict,uid=U,db=DB):return scan(db,d)
    @api.post('/listings/sync')
    def sync(d:dict,uid=U,db=DB):
        bid=d.get('build_id')
        if bid is not None and (type(bid) is not int or not 1 <= bid < 2**63):bad('Неверный идентификатор сборки')
        before=build(db,uid,bid)['total_best'] if bid is not None else None
        packets=d.get('searches');kind=d.get('kind','paste')
        if kind not in ('refresh','paste','import') or not isinstance(packets,list) or not 1<=len(packets)<=5:bad('Неверный пакет объявлений')
        if any(not isinstance(p, dict) or not isinstance(p.get('ads'), list) for p in packets):bad('Неверный пакет объявлений')
        if sum(len(p['ads']) for p in packets)>1000:raise HTTPException(413,'Лимит — 1000 объявлений')
        overrides=d.get('model_overrides', {})
        if not isinstance(overrides, dict) or any(v is not None and (type(v) is not int or not 1 <= v < 2**63) for v in overrides.values()):
            bad('Неверные идентификаторы моделей в импорте')
        lock_search_owner(db, uid)
        if db.execute("select count(*) n from sync_batch where user_id=%s and received_at>now()-interval '1 minute'",(uid,)).fetchone()['n']>=6:raise HTTPException(429,'До шести обновлений в минуту')
        report={k:[] for k in ['cheaper','pricier','unchanged','new','reserved','not_found','rejected']};changed=set();received=0;accepted=0
        observations = {}
        for p in packets:
            view=scan(db,p);report['rejected']+=view['rejected'];received+=len(p['ads'])
            pages=p.get('pages', [1])
            if not isinstance(pages, list) or len(pages)>10 or any(type(page) is not int or page<1 for page in pages):bad('Неверный список страниц')
            sid=db.execute('insert into avito_search(norm_url,city_id,last_synced_at,last_synced_by,pages_synced) values(%s,1,now(),%s,%s) on conflict(norm_url) do update set last_synced_at=now(),last_synced_by=excluded.last_synced_by,pages_synced=excluded.pages_synced returning id',(view['search_url'],uid,len(pages))).fetchone()['id']
            oldids={i['listing_id'] for i in db.execute('select listing_id from listing_in_search where search_id=%s',(sid,))};seen=set()
            for item in view['ads']:
                a=item['ad'];id=a['id'];m=item['model'];mid=overrides.get(str(id),m['id'] if m else None)
                if mid:model(db,mid)
                old=db.execute('select * from listing where avito_id=%s for update',(id,)).fetchone()
                seller=a.get('seller') or {};seller=seller if isinstance(seller,dict) else {}
                shop=a.get('is_shop',True if seller.get('storefront') or seller.get('logo') else None)
                condition=a.get('condition','unknown')
                if condition not in ('new','used','unknown'):condition='unknown'
                if condition=='unknown' and re.search('б/у|бывш|пользовал',str(a.get('snippet',''))+' '+a['title'],re.I):condition='used'
                city=1 if view['city'] in ('moskva','Москва','москва') else None
                if a.get('place') and re.search(r'санкт-петербург|казань|новосибирск',str(a['place']),re.I):city=None
                r=db.execute("""insert into listing(avito_id,url,city_id,model_id,title,snippet,place,condition,seller_name,is_shop,reserved,price) values(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                on conflict(avito_id) do update set price=excluded.price,last_seen_at=now(),title=excluded.title,model_id=case when %s then excluded.model_id else coalesce(excluded.model_id,listing.model_id) end,reserved=excluded.reserved,status='active',condition=case when excluded.condition='unknown' then listing.condition else excluded.condition end,is_shop=coalesce(excluded.is_shop,listing.is_shop) returning *""",(id,a['url'],city,mid,a['title'],a.get('snippet'),a.get('place'),condition,seller.get('name'),shop,a.get('reserved',False),a['price'],str(id) in overrides)).fetchone()
                lid=r['id'];seen.add(lid);accepted+=1
                previous = (old['price'], old['reserved']) if old else None
                current = (r['price'], r['reserved'])
                if previous != current:
                    initial = observations[lid][0] if lid in observations else previous
                    observations[lid] = (initial, current, sid)
                db.execute('insert into listing_in_search(search_id,listing_id) values(%s,%s) on conflict(search_id,listing_id) do update set last_seen_at=now()',(sid,lid))
                prev=old['price'] if old else None;group='new' if old is None else 'cheaper' if r['price']<prev else 'pricier' if r['price']>prev else 'unchanged'
                entry=dict(listing=r,old_price=prev,new_price=r['price']);report[group].append(entry)
                if r['reserved']:report['reserved'].append(entry)
                changed.update([mid,r['model_id'],old['model_id'] if old else None])
            for missing in oldids-seen:
                row=db.execute('select * from listing where id=%s',(missing,)).fetchone()
                report['not_found'].append(dict(listing=row,old_price=row['price'],new_price=None))
            db.execute('update app_user set userscript_version=%s,userscript_seen_at=now() where id=%s',(str(p.get('version','0.1.0'))[:40],uid))
        for lid, (initial, current, search_id) in observations.items():
            if initial != current:
                db.execute('''insert into listing_observation(listing_id,price,reserved,search_id,user_id)
                    values(%s,%s,%s,%s,%s) on conflict(listing_id,observed_at) do update
                    set price=excluded.price,reserved=excluded.reserved,search_id=excluded.search_id''',
                    (lid, *current, search_id, uid))
        for mid in sorted(changed-{None}):refresh_model(db,mid)
        report.update(build_before=before,build_after=build(db,uid,bid)['total_best'] if bid else None)
        batch=db.execute('insert into sync_batch(user_id,kind,ads_received,ads_accepted,ads_rejected,build_id,report) values(%s,%s,%s,%s,%s,%s,%s) returning id',(uid,kind,received,accepted,len(report['rejected']),bid,Jsonb(jsonable_encoder(report)))).fetchone()['id']
        return dict(batch_id=batch,**report)
    @api.get('/sync-batches/{batch}')
    def report(batch:int,uid=U,db=DB):
        r=required(db.execute('select report from sync_batch where id=%s and user_id=%s',(batch,uid)).fetchone());return dict(batch_id=batch,**r['report'])
    @api.get('/models/{mid}/listings')
    def ads(mid:int,sort:str='price',only_private:bool=False,hide_on_order:bool=False,hide_other_cities:bool=True,only_below_market:bool=False,limit:int=100,offset:int=0,uid=U,db=DB):
        return ad_page(db,uid,"model_id=%s and status<>'removed'",[mid],sort,only_private,hide_on_order,hide_other_cities,only_below_market,limit,offset)
    @api.get('/searches/{sid}/listings')
    def found(sid:int,sort:str='price',only_private:bool=False,hide_on_order:bool=False,hide_other_cities:bool=True,only_below_market:bool=False,limit:int=100,offset:int=0,uid=U,db=DB):
        required(db.execute('''select 1 from build_slot_search s join build b on b.id=s.build_id
            where s.search_id=%s and b.user_id=%s limit 1''',(sid,uid)).fetchone())
        return ad_page(db,uid,"id in(select listing_id from listing_in_search where search_id=%s) and status<>'removed'",[sid],sort,only_private,hide_on_order,hide_other_cities,only_below_market,limit,offset)
    @api.get('/listings/{lid}')
    def listing(lid:int,uid=U,db=DB):
        a=required(db.execute('select * from listing where id=%s',(lid,)).fetchone());a['history']=db.execute('select observed_at,price from listing_observation where listing_id=%s order by observed_at',(lid,)).fetchall();return a
    @api.post('/listings/{lid}/corrections')
    def correction(lid:int,d:dict,uid=U,db=DB):
        a=listing(lid,uid,db);k=d.get('kind');mid=d.get('model_id')
        if k not in ('is_shop','is_private','other_model','removed','still_selling'):bad('Неизвестная поправка')
        if k=='other_model':model(db,mid)
        db.execute('insert into listing_correction(listing_id,user_id,kind,model_id) values(%s,%s,%s,%s) on conflict(listing_id,user_id,kind) do update set model_id=excluded.model_id,created_at=now()',(lid,uid,k,mid))
        if k in ('is_shop','is_private'):db.execute('update listing set is_shop=%s where id=%s',(k=='is_shop',lid))
        elif k=='other_model':db.execute('update listing set model_id=%s where id=%s',(mid,lid))
        else:db.execute('update listing set status=%s where id=%s',('removed' if k=='removed' else 'active',lid))
        for ident in {a['model_id'],mid}-{None}:refresh_model(db,ident)
        return listing(lid,uid,db)
    @api.put('/builds/{bid}/slots/{slot}/tracked/{lid}',status_code=204)
    def track(bid:int,slot:str,lid:int,uid=U,db=DB):
        slotcheck(db,uid,bid,slot);listing(lid,uid,db);db.execute('insert into tracked_listing(build_id,slot,listing_id) values(%s,%s,%s) on conflict do nothing',(bid,slot,lid))
    @api.delete('/builds/{bid}/slots/{slot}/tracked/{lid}',status_code=204)
    def untrack(bid:int,slot:str,lid:int,uid=U,db=DB):
        slotcheck(db,uid,bid,slot);db.execute('delete from tracked_listing where build_id=%s and slot=%s and listing_id=%s',(bid,slot,lid))
