"""Сбор цен с открытых страниц. Один последовательный запрос на магазин каждые 7 секунд."""
import argparse,concurrent.futures,datetime,json,re,time
from urllib.parse import urljoin,urlsplit
import httpx
from bs4 import BeautifulSoup
from psycopg.types.json import Jsonb
from database import conn,boot,SLOTS
from specs import read_specs
from catalog_names import display_name, identity, is_section

feeds={
'regard':('www.regard.ru',['catalog/1001/processory','catalog/1013/videokarty','catalog/1000/materinskie-platy','catalog/1010/operativnaya-pamyat','catalog/1015/nakopiteli-ssd','catalog/1225/bloki-pitaniya','catalog/1032/korpusa','catalog/5162/kulery-dlya-processorov'],r'^/product/\d+/[^/]+/?$'),
'compday':('www.compday.ru',['komplektuyuszie/'+s+'/' for s in ['protsessory','videokarty','materinskie-platy','moduli-pamyati','ssd-nakopiteli','bloki-pitaniya','korpusa','sistemy-ohlazhdeniya/Kulery_dlya_processorov']],r'^/komplektuyuszie/.+/\d+\.htm$'),
'kns':('www.kns.ru',['catalog/'+s+'/' for s in ['komplektuyuschie/protsessory','komplektuyuschie/videokarty','komplektuyuschie/platy','komplektuyuschie/pamyat','komplektuyuschie/ssd','komplektuyuschie/bloki-pitaniya','komplektuyuschie/korpusa','kuler-dlya-processora']],r'/product/[^/]+/$'),
'xcom':('www.xcom-shop.ru',['catalog/komplektyyuschie_dlya_pk_i_noytbykov/'+s+'/' for s in ['protsessory','videokarty','materinskie_platy','operativnaya_pamyat','ssd_nakopiteli','bloki_pitaniya','korpysa','ohlazhdenie_kompyutera/vozdyshnye_kylery_dlya_protsessorov']],r'_[0-9]+\.html$'),
'nix':('www.nix.ru',['price/price_list.html?section='+s for s in ['cpu_all','video_cards_all','motherboards_all','memory_modules_all','ssd_all','power_supplies_all','cases_all','coolers_fans_all']],r'/autocatalog/[^/]+/[^/]+_\d+\.html$')}
def number(val):
    if val is None:return None
    m=re.search(r'\d[\d\s\xa0]*(?:[.,]\d{1,2})?',str(val))
    if m:
        n=int(float(re.sub(r'\s','',m[0]).replace(',','.')))
        if 0<n<10000000:return n
def nested(x):
    if isinstance(x,dict):
        yield x
        for v in x.values():yield from nested(v)
    elif isinstance(x,list):
        for v in x:yield from nested(v)

def availability(value):
    text = str(value).strip().lower()
    if re.search(r'outofstock|soldout|discontinued|preorder|presale|backorder|нет\s+в\s+наличии|отсутствует|под\s+заказ', text):
        return False
    if re.search(r'instock|limitedavailability|в\s+наличии|на\s+складе', text):
        return True
    return None

def parse(html,shop):
    soup=BeautifulSoup(html,'html.parser')
    h=soup.select_one('h1');name=' '.join(h.stripped_strings) if h else ''
    price=stock=None
    for script in soup.select('script[type="application/ld+json"]'):
        try:obj=json.loads(script.string or '')
        except ValueError:continue
        for x in nested(obj):
            if x.get('@type')=='Product':
                name=x.get('name') or name
                for offer in nested(x.get('offers',{})):
                    if offer.get('priceCurrency','RUB') in ('RUB','RUR') and (pr:=number(offer.get('price') or offer.get('lowPrice'))):
                        price=pr;stock=availability(offer.get('availability'));break
                if price:break
        if price:break
    for node in soup.select('[itemprop="price"], meta[property="product:price:amount"]'):
        if not price:price=number(node.get('content') or node.get_text(strip=True))
    av=soup.select_one('[itemprop="availability"]')
    if av:
        marked=availability(av.get('href') or av.get('content') or av.get_text())
        if marked is not None:stock=marked
    raw=' '.join(soup.stripped_strings)
    if stock is None:
        if re.search('нет в наличии|товар отсутствует',raw[:4500],re.I):stock=False
        elif re.search('товар доступен|в наличии|на складе|добавить в корзину',raw,re.I):stock=True
    if not price and shop=='compday':
        node=soup.select_one('b.card.price, b.actual.cash.price')
        if node:price=number(node.get_text(strip=True))
    if not price and shop=='compday':
        m=re.search(r'(?:со скидкой|цена)\s*[:：]?\s*(\d[\d\s]{1,10})\s*(?:руб|₽)',raw,re.I)
        if m:price=number(m[1])
    if not name or not price:raise ValueError('нет подтверждённой цены на карточке')
    return name[:220],price,stock
def save(shop,slot,url,name,price,stock,specs=None):
    if is_section(url, name):
        raise ValueError('служебная страница товара')
    raw=name
    name=display_name(slot,raw)
    norm=identity(name)
    if not norm:raise ValueError('пустое название')
    with conn() as db:
        id=db.execute("""insert into model(slot,brand,name,norm_name,key_specs,aliases) values(%s,%s,%s,%s,%s,%s)
          on conflict(slot,norm_name) do update set updated_at=now(), aliases=array(select distinct unnest(model.aliases || excluded.aliases)) returning id""",(slot,norm.split()[0],name,norm,'',[raw])).fetchone()['id']
        if specs:
            db.execute("update model set specs=specs || %s,key_specs=%s where id=%s",(Jsonb(specs),', '.join(map(str,specs.values())),id))
        sid=db.execute('select id from shop where code=%s',(shop,)).fetchone()['id']
        off=db.execute("""insert into shop_offer(shop_id,model_id,url,price,in_stock,checked_at,changed_at) values(%s,%s,%s,%s,%s,now(),now())
        on conflict(shop_id,model_id) do update set url=excluded.url,price=excluded.price,in_stock=excluded.in_stock,checked_at=now(),fail_count=0,changed_at=case when shop_offer.price is distinct from excluded.price then now() else shop_offer.changed_at end returning id""",(sid,id,url,price,stock)).fetchone()['id']
        db.execute('insert into shop_price_history values(%s,now(),%s,%s)',(off,price,stock))
        db.execute("insert into price_origin values(%s,'магазин') on conflict(offer_id) do update set origin=excluded.origin",(off,))
        from pricing import refresh_model
        refresh_model(db,id)
def collect(shop,slots,limit):
    host,paths,pattern=feeds[shop];last=0;ok=0;errors=[]
    with httpx.Client(timeout=14,follow_redirects=True,headers={'User-Agent':'SborkaCen/1.0 (educational price monitor)'}) as client:
        def get(url):
            nonlocal last
            time.sleep(max(0,7-(time.monotonic()-last)));last=time.monotonic()
            r=client.get(url);r.raise_for_status()
            if r.url.host.removeprefix('www.')!=host.removeprefix('www.'):raise ValueError('другой домен')
            return r.content.decode('cp1251' if shop=='nix' else 'utf8','replace')
        for slot in slots:
            try:
                base='https://'+host+'/'+paths[SLOTS.index(slot)]
                page=BeautifulSoup(get(base),'html.parser')
                urls=list(dict.fromkeys(urljoin(base,a['href']).split('?')[0].split('#')[0] for a in page.select('a[href]') if re.search(pattern,urlsplit(a['href']).path,re.I) and urlsplit(urljoin(base,a['href'])).hostname==host))
                if shop=='regard':urls=list(dict.fromkeys(u for u in urls if not re.search('/(reviews|questions|characteristics)/?$',u)))
                if not urls:raise ValueError('в разделе нет распознанных ссылок')
                with conn() as db:
                    due=[r['url'] for r in db.execute("""select distinct o.url from shop_offer o join model m on o.model_id=m.id join shop s on s.id=o.shop_id join build_slot bs on bs.model_id=m.id join price_origin po on po.offer_id=o.id where s.code=%s and m.slot=%s and po.origin='магазин' and o.checked_at<now()-interval '6 hours'""",(shop,slot))]
                for url in dict.fromkeys(due+urls[:limit]):
                    try:
                        html=get(url);name,price,stock=parse(html,shop);save(shop,slot,url,name,price,stock,read_specs(html,slot,name));ok+=1;print(shop,slot,price,name[:70],flush=True)
                    except (httpx.HTTPError,ValueError) as e:errors.append(str(e)[:180])
            except (httpx.HTTPError,ValueError) as e:errors.append(str(e)[:180])
    with conn() as db:db.execute("insert into job(kind,payload,status,last_error) values(%s,%s,%s,%s)",('shop:'+shop,Jsonb({'updated':ok,'errors':errors}), 'done' if ok else 'failed','; '.join(errors)[:1000] or None))
    return ok
def run(slots,limit):
    with concurrent.futures.ThreadPoolExecutor(5) as pool:return sum(pool.map(lambda s:collect(s,slots,limit),feeds))
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--all',action='store_true');p.add_argument('--limit',type=int,default=2);args=p.parse_args()
    boot();print('updated',run(SLOTS if args.all else ['cpu'],args.limit))
