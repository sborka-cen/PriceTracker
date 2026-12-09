from pathlib import Path
from catalog_names import identity
import os,json,secrets,subprocess,re,time
import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
ROOT=Path(__file__).resolve().parent
DATA=Path(os.environ.get("PRICE_DATA",ROOT/"var"))
PORT=int(os.environ.get("PRICE_PGPORT",55483))
SLOTS=['cpu','gpu','motherboard','ram','storage','psu','case','cooler']
def conn():
    if os.environ.get('DATABASE_URL'):return psycopg.connect(os.environ['DATABASE_URL'],row_factory=dict_row)
    return psycopg.connect(host='127.0.0.1',port=PORT,dbname='postgres',user='priceapp',password=(DATA/'db.key').read_text().strip(),row_factory=dict_row)
def pg_bin():
    import shutil
    path=shutil.which('pg_ctl') or next((str(p) for p in sorted(Path('C:/Program Files/PostgreSQL').glob('*/bin/pg_ctl.exe'),reverse=True)),None)
    if not path:raise RuntimeError('Установи PostgreSQL 16+ или задай DATABASE_URL.')
    return Path(path).parent
def boot():
    if not os.environ.get('DATABASE_URL'):
        DATA.mkdir(exist_ok=True,parents=True);key=DATA/'db.key';pg=DATA/'pgdata';bin=pg_bin()
        if not key.exists():key.write_text(secrets.token_urlsafe(36)+'\n')
        if not (pg/'PG_VERSION').exists():
            subprocess.run([bin/'initdb','-D',pg,'-U','priceapp','--auth=scram-sha-256','--pwfile',key,'--encoding=UTF8','--locale=C'],check=True,stdout=subprocess.DEVNULL)
        if subprocess.run([bin/'pg_ctl','-D',pg,'status'],capture_output=True).returncode:
            subprocess.run([bin/'pg_ctl','-D',pg,'-l',DATA/'postgres.log','-o',f'-p {PORT} -h 127.0.0.1','-w','start'],check=True)
    with conn() as db:
        if not db.execute("select to_regclass('app_user') x").fetchone()['x']:
            db.execute((ROOT/'docs/schema.sql').read_text(encoding='utf-8-sig'))
        if not db.execute("select 1 from pg_constraint where conrelid='app_user'::regclass and conname='account_credentials'").fetchone():
            db.execute("""alter table app_user alter email drop not null,
                alter password_hash drop not null, alter terms_accepted_at drop not null,
                add constraint account_credentials check (num_nonnulls(email,password_hash,terms_accepted_at) in (0,3))""")
        db.execute("""CREATE TABLE IF NOT EXISTS price_origin (offer_id bigint primary key references shop_offer on delete cascade, origin text not null);
        CREATE TABLE IF NOT EXISTS price_event (id bigserial primary key,build_id bigint references build on delete cascade,at timestamptz not null default now(),label text not null,delta integer);
        CREATE TABLE IF NOT EXISTS tg_cursor(id integer primary key,offset_id bigint not null);""")
        db.execute('alter table build_daily add column if not exists confirmed_total_best integer')
        if not db.execute('select 1 from model limit 1').fetchone():
            seed(db)
            from portable import restore
            restore(db)
def seed(db):
    catalog=[
    ('cpu','AMD','Ryzen 7 7800X3D','AM5, 8 ядер, 120 Вт',38990,{'socket':'AM5','tdp':120}),
    ('gpu','MSI','RTX 4070 Super Ventus 2X','12 ГБ, 242 мм, 220 Вт',64990,{'length':242,'tdp':220}),
    ('motherboard','MSI','MAG B650 Tomahawk WiFi','AM5, ATX, DDR5',21490,{'socket':'AM5','memory':'DDR5','form':'ATX'}),
    ('ram','Kingston','Fury Beast 32 ГБ DDR5','DDR5-6000, 2×16 ГБ',10990,{'memory':'DDR5'}),
    ('storage','Samsung','990 Pro 2 ТБ','M.2 NVMe, PCIe 4.0',17490,{}),
    ('psu','be quiet!','Pure Power 12 M 850W','850 Вт, ATX 3.0',12790,{'watts':850}),
    ('case','Lian Li','Lancool 216','ATX, кулер до 160 мм',9990,{'height':160,'length':392,'forms':['ATX','mATX','ITX']}),
    ('cooler','Thermalright','Phantom Spirit 120 SE','154 мм, AM5/LGA1700',3990,{'height':154,'sockets':['AM5','LGA1700']}),
    ('cpu','Intel','Core i5-12400F','LGA1700, 6 ядер',12400,{'socket':'LGA1700','tdp':117}),
    ('motherboard','MSI','PRO B760M-P DDR4','LGA1700, mATX, DDR4',11200,{'socket':'LGA1700','memory':'DDR4','form':'mATX'}),
    ('ram','Kingston','Fury Beast 16 ГБ DDR4','DDR4-3200, 16 ГБ',3400,{'memory':'DDR4'}),
    ('cpu','AMD','Ryzen 5 7600','AM5, 6 ядер',17900,{'socket':'AM5','tdp':65}),
    ('motherboard','ASRock','B650M-HDV/M.2','AM5, DDR5, mATX',13900,{'socket':'AM5','memory':'DDR5','form':'mATX'})]
    for slot,brand,name,spec,price,attrs in catalog:
        full=brand+' '+name
        id=db.execute('insert into model(slot,brand,name,norm_name,aliases,specs,key_specs) values(%s,%s,%s,%s,%s,%s,%s) returning id',(slot,brand,full,identity(full),[name],Jsonb(attrs),spec)).fetchone()['id']
        # Исторический образец из комплекта, не актуальная котировка.
        shop=db.execute("select id,base_url from shop where code='regard'").fetchone()
        offer=db.execute("insert into shop_offer(shop_id,model_id,url,price,in_stock,checked_at) values(%s,%s,%s,%s,true,'2026-10-29') returning id",(shop['id'],id,shop['base_url'],price)).fetchone()['id']
        db.execute("insert into price_origin values(%s,'пример каталога')",(offer,))
        db.execute("insert into shop_price_history values(%s,'2026-10-29',%s,true)",(offer,price))
def stop():
    if not os.environ.get('DATABASE_URL') and (DATA/'pgdata/postmaster.pid').exists():
        subprocess.run([pg_bin()/'pg_ctl','-D',DATA/'pgdata','-w','stop'],check=True)
