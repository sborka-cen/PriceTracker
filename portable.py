"""Экспортируются только модели, магазины и цены. Личные таблицы не читаются."""
import json
from database import ROOT,conn
from psycopg.types.json import Jsonb
def export():
    with conn() as db:
        data=db.execute("""select m.slot,m.name,m.norm_name,m.brand,m.aliases,m.specs,m.key_specs,s.code shop,o.url,o.price,o.in_stock,o.checked_at from model m join shop_offer o on o.model_id=m.id join shop s on s.id=o.shop_id join price_origin p on p.offer_id=o.id where p.origin='магазин' and o.url not like '%%/reviews' order by m.id,s.id""").fetchall()
    (ROOT/'catalog-snapshot.json').write_text(json.dumps(data,ensure_ascii=False,indent=2,default=str),encoding='utf8')
    return len(data)
def restore(db):
    f=ROOT/'catalog-snapshot.json'
    if not f.exists():return
    for r in json.loads(f.read_text(encoding='utf8')):
        mid=db.execute("""insert into model(slot,name,norm_name,brand,specs,key_specs,aliases) values(%s,%s,%s,%s,%s,%s,%s) on conflict(slot,norm_name) do update set specs=model.specs||excluded.specs returning id""",(r['slot'],r['name'],r['norm_name'],r['brand'],Jsonb(r['specs']),r['key_specs'],r.get('aliases',[]))).fetchone()['id']
        oid=db.execute("""insert into shop_offer(shop_id,model_id,url,price,in_stock,checked_at,changed_at) select id,%s,%s,%s,%s,%s,%s from shop where code=%s on conflict(shop_id,model_id) do update set url=excluded.url,price=excluded.price,in_stock=excluded.in_stock,checked_at=excluded.checked_at returning id""",(mid,r['url'],r['price'],r['in_stock'],r['checked_at'],r['checked_at'],r['shop'])).fetchone()['id']
        db.execute("insert into price_origin values(%s,'магазин') on conflict(offer_id) do update set origin=excluded.origin",(oid,))
        db.execute('insert into shop_price_history values(%s,%s,%s,%s) on conflict do nothing',(oid,r['checked_at'],r['price'],r['in_stock']))
        db.execute("""insert into model_price_daily(model_id,city_id,day,new_min) values(%s,1,%s::timestamptz::date,%s) on conflict(model_id,city_id,day) do update set new_min=least(excluded.new_min,model_price_daily.new_min)""",(mid,r['checked_at'],r['price'] if r['in_stock'] else None))
if __name__=='__main__':print(export())
