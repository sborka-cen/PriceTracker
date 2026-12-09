import os,secrets,hashlib,re,json
from decimal import Decimal
from fastapi import FastAPI,Depends,Request,Response,HTTPException,Body,APIRouter
from fastapi.responses import FileResponse,JSONResponse,RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.encoders import jsonable_encoder
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
import psycopg
from database import ROOT,conn,SLOTS
from pricing import build,model,required,owner,issues,snapshot,slot_checks,blocks_selection,notification_payload
from market import attach, check_search_limit, lock_search_owner
app=FastAPI(title='Сборка Цен')
api=APIRouter(prefix='/api')
ph=PasswordHasher()
def dbdep():
    with conn() as db:yield db
DB=Depends(dbdep)
def token(req):return hashlib.sha256(req.cookies.get('session','').encode()).digest()
def active_session(req,db):
    return db.execute('select user_id from user_session where token_hash=%s and expires_at>now()',(token(req),)).fetchone()

def user(req:Request,db=DB):
    a=active_session(req,db)
    if not a:raise HTTPException(401,'Войдите в аккаунт')
    return a['user_id']
U=Depends(user)
def fail(msg):raise HTTPException(422,msg)
@app.exception_handler(HTTPException)
async def error(req,e):return JSONResponse({'code':str(e.status_code),'message':e.detail},status_code=e.status_code)
@app.exception_handler(psycopg.IntegrityError)
async def constraint(req,e):return JSONResponse({'code':'conflict','message':'Значение уже существует или нарушает ограничение данных'},status_code=409)
@app.middleware('http')
async def guard(req,call):
    origin = req.headers.get('origin')
    if req.url.path.startswith('/api/') and req.method not in ('GET', 'HEAD', 'OPTIONS') and origin:
        expected = f"{req.url.scheme}://{req.url.netloc}"
        if origin.lower() != expected.lower():
            return JSONResponse({'message': 'Недопустимый источник запроса'}, status_code=403)
    return await call(req)
def profile(db,uid):
    r=db.execute('select * from app_user where id=%s',(uid,)).fetchone()
    unread=db.execute('select count(*) n from notification where user_id=%s and read_at is null',(uid,)).fetchone()['n']
    return dict(id=uid,email=r['email'],is_guest=r['email'] is None,city='moskva',telegram={'username':r['tg_username'],'linked_at':r['tg_linked_at']} if r['tg_chat_id'] else None,avito_pages_per_search=r['avito_pages_per_search'],quiet_hours={'from':str(r['quiet_from'])[:5],'to':str(r['quiet_to'])[:5]} if r['quiet_from'] else None,userscript=r['userscript_version'],unread_notifications=unread)
def sess(db,uid,res):
    t=secrets.token_urlsafe(32);db.execute("insert into user_session(token_hash,user_id,expires_at) values(%s,%s,now()+interval '30 days')",(hashlib.sha256(t.encode()).digest(),uid))
    res.set_cookie('session',t,max_age=2592000,httponly=True,samesite='lax',secure=os.getenv('HTTPS_ONLY')=='1')
@api.post('/auth/guest')
def guest(req:Request,res:Response,db=DB):
    session=active_session(req,db)
    if session:
        return profile(db,session['user_id'])
    uid=db.execute('insert into app_user(city_id) values(1) returning id').fetchone()['id']
    sess(db,uid,res)
    return profile(db,uid)

@api.post('/auth/register',status_code=201)
def register(d:dict,req:Request,res:Response,db=DB):
    email=str(d.get('email','')).strip().lower();pw=d.get('password','')
    if not re.fullmatch(r'[^@\s]{1,100}@[^@\s]{1,100}\.[^@\s]+',email) or not isinstance(pw,str) or not 10<=len(pw)<=256 or d.get('accept_terms') is not True:fail('Проверьте почту, пароль (10–256 символов) и согласие с правилами')
    session=active_session(req,db)
    if d.get('upgrade_guest') and not session:
        raise HTTPException(401,'Гостевая сессия завершилась. Откройте страницу входа.')
    if session:
        id=session['user_id']
        row=db.execute('update app_user set email=%s,password_hash=%s,terms_accepted_at=now() where id=%s and email is null returning id',(email,ph.hash(pw),id)).fetchone()
        if not row:
            raise HTTPException(409,'Вы уже вошли в аккаунт')
        db.execute('delete from user_session where user_id=%s',(id,))
    else:
        id=db.execute('insert into app_user(email,password_hash,city_id,terms_accepted_at) values(%s,%s,1,now()) returning id',(email,ph.hash(pw))).fetchone()['id']
    db.execute("""insert into notification_rule(user_id,scope,kind,threshold_rub)
        select %s,'default','build_cheaper',1000 where not exists
        (select 1 from notification_rule where user_id=%s and scope='default' and kind='build_cheaper')""",(id,id))
    sess(db,id,res);return profile(db,id)
@api.post('/auth/login')
def login(d:dict,res:Response,db=DB):
    u=db.execute('select * from app_user where email=%s',(str(d.get('email','')).strip().lower(),)).fetchone()
    try:
        if not u or not ph.verify(u['password_hash'],str(d.get('password',''))):raise VerificationError()
    except VerificationError:raise HTTPException(401,'Неверная почта или пароль')
    sess(db,u['id'],res);return profile(db,u['id'])
@api.post('/auth/logout',status_code=204)
def logout(req:Request,res:Response,db=DB):
    db.execute('delete from user_session where token_hash=%s',(token(req),));res.delete_cookie('session')
@api.get('/me')
def me(uid=U,db=DB):return profile(db,uid)
@api.patch('/me')
def settings(d:dict,uid=U,db=DB):
    if 'avito_pages_per_search' in d:
        val=d['avito_pages_per_search']
        if type(val)!=int or not 1<=val<=10:fail('Допустимо от 1 до 10 страниц')
        db.execute('update app_user set avito_pages_per_search=%s where id=%s',(val,uid))
    if 'quiet_hours' in d:
        q=d['quiet_hours'] if d['quiet_hours'] is not None else {}
        if not isinstance(q, dict):fail('Неверный формат тихих часов')
        if q and not all(re.fullmatch('(?:[01][0-9]|2[0-3]):[0-5][0-9]',str(q.get(k,''))) for k in ('from','to')):fail('Неверное время')
        db.execute('update app_user set quiet_from=%s,quiet_to=%s where id=%s',(q.get('from'),q.get('to'),uid))
    return profile(db,uid)
@api.post('/me/password',status_code=204)
def password(d:dict,req:Request,uid=U,db=DB):
    u=db.execute('select password_hash from app_user where id=%s',(uid,)).fetchone()
    if not u['password_hash']:fail('Сначала зарегистрируйтесь в настройках аккаунта')
    try:ph.verify(u['password_hash'],str(d.get('current_password','')))
    except VerificationError:fail('Неверный текущий пароль')
    pw=str(d.get('new_password',''))
    if not 10<=len(pw)<=256:fail('Новый пароль должен содержать 10–256 символов')
    db.execute('update app_user set password_hash=%s where id=%s',(ph.hash(pw),uid));db.execute('delete from user_session where user_id=%s and token_hash<>%s',(uid,token(req)))
@api.post('/me/telegram/link-code')
def tgcode(uid=U,db=DB):
    if not os.getenv('TELEGRAM_BOT_TOKEN') or not os.getenv('TELEGRAM_BOT_NAME'):raise HTTPException(503,'В настройках сервера не указан Telegram-бот')
    code=secrets.token_hex(4).upper();db.execute('delete from telegram_link_code where user_id=%s',(uid,))
    row=db.execute("insert into telegram_link_code values(%s,%s,now()+interval '10 minutes') returning expires_at",(code,uid)).fetchone()
    return dict(**row,code=code,bot_url='https://t.me/'+os.environ['TELEGRAM_BOT_NAME']+'?start='+code)
@api.delete('/me/telegram',status_code=204)
def unlink(uid=U,db=DB):db.execute('update app_user set tg_chat_id=null,tg_username=null,tg_linked_at=null where id=%s',(uid,))
def info(d,old=None):
    v={**(old or {}),**d};name=str(v.get('name','')).strip();budget=v.get('budget');note=str(v.get('note') or '')
    if not 1<=len(name)<=120 or len(note)>1500 or budget is not None and (type(budget)!=int or not 0<=budget<=2000000000):fail('Проверьте название, заметку и бюджет')
    return name,note,budget
def create(db,uid,d):
    bid=db.execute('insert into build(user_id,name,note,budget) values(%s,%s,%s,%s) returning id',(uid,*info(d))).fetchone()['id']
    db.execute('insert into build_slot(build_id,slot) select %s,unnest(enum_range(null::slot_kind))',(bid,));return bid
@api.get('/builds')
def builds(uid=U,db=DB):
    data=[]
    for r in db.execute('select id from build where user_id=%s order by updated_at desc,id desc',(uid,)).fetchall():
        b=build(db,uid,r['id']);data.append({**b,'compat_issues':len(b['compat_issues'])})
    return data
@api.post('/builds',status_code=201)
def create_build(d:dict,uid=U,db=DB):return build(db,uid,create(db,uid,d))
@api.get('/builds/{bid}')
def getbuild(bid:int,uid=U,db=DB):return build(db,uid,bid)
@api.patch('/builds/{bid}')
def edit(bid:int,d:dict,uid=U,db=DB):
    old=owner(db,uid,bid,for_update=True);db.execute('update build set name=%s,note=%s,budget=%s,updated_at=now() where id=%s',(*info(d,old),bid));return build(db,uid,bid)
@api.delete('/builds/{bid}',status_code=204)
def delete(bid:int,uid=U,db=DB):owner(db,uid,bid);db.execute('delete from build where id=%s',(bid,))
@api.post('/builds/{bid}/duplicate',status_code=201)
def duplicate(bid:int,d:dict,uid=U,db=DB):
    old=owner(db,uid,bid)
    if d.get('copy_searches'):
        lock_search_owner(db, uid)
        copied = db.execute('select count(*) n from build_slot_search where build_id=%s', (bid,)).fetchone()['n']
        check_search_limit(db, uid, copied)
    new=create(db,uid,{**old,**d})
    if d.get('copy_models',True):
        db.execute("""update build_slot dst set model_id=src.model_id,source=case when %s then src.source else 'auto' end from build_slot src where src.build_id=%s and dst.build_id=%s and dst.slot=src.slot""",(bool(d.get('copy_sources',True)),bid,new))
    if d.get('copy_searches'):db.execute('insert into build_slot_search(build_id,slot,search_id,label) select %s,slot,search_id,label from build_slot_search where build_id=%s',(new,bid))
    if d.get('copy_rules'):db.execute("insert into notification_rule(user_id,scope,kind,build_id,threshold_rub,threshold_pct,target_price,to_telegram,is_enabled) select user_id,scope,kind,%s,threshold_rub,threshold_pct,target_price,to_telegram,is_enabled from notification_rule where scope='build' and build_id=%s",(new,bid))
    b=build(db,uid,new);snapshot(db,b,'Сборка скопирована');return b
@api.put('/builds/{bid}/slots/{slot}')
def putslot(bid:int,slot:str,d:dict,uid=U,db=DB):
    owner(db,uid,bid,for_update=True)
    if slot not in SLOTS:fail('Неизвестный слот')
    r=required(db.execute('select * from build_slot where build_id=%s and slot=%s',(bid,slot)).fetchone())
    mid=d.get('model_id',r['model_id']);source=d.get('source',r['source'])
    if source not in ('new','used','auto'):fail('Неизвестный источник')
    if mid is not None and (type(mid) is not int or not 1 <= mid < 2**63):fail('Неверный идентификатор модели')
    if mid == r['model_id'] and source == r['source']:
        return next(s for s in build(db, uid, bid)['slots'] if s['slot'] == slot)
    if mid is not None and mid != r['model_id']:
        candidate=model(db,mid)
        if candidate['slot']!=slot:fail('Модель относится к другой категории')
        parts={part['slot']:part for part in db.execute(
            'select m.slot,m.specs from build_slot s join model m on s.model_id=m.id where s.build_id=%s',(bid,))}
        parts[slot]=candidate
        for issue in slot_checks(parts,slot):
            if blocks_selection(issue):fail(issue['text'])
    if mid!=r['model_id']:db.execute('delete from tracked_listing where build_id=%s and slot=%s',(bid,slot))
    db.execute('update build_slot set model_id=%s,source=%s where build_id=%s and slot=%s',(mid,source,bid,slot))
    db.execute('update build set updated_at=now() where id=%s',(bid,));b=build(db,uid,bid);snapshot(db,b,'Изменён состав: '+slot)
    if b['compat_issues']:
        rules = db.execute("""select id,to_telegram from notification_rule where user_id=%s
            and kind='incompatible_swap' and is_enabled and scope in ('default','build')
            and (build_id is null or build_id=%s)""",(uid,bid)).fetchall()
        if rules:
            db.execute("insert into notification(user_id,kind,text,build_id,payload) values(%s,'incompatible_swap',%s,%s,%s)",(uid,b['compat_issues'][0]['text'],bid,notification_payload(rules)))
    return next(s for s in b['slots'] if s['slot']==slot)
@api.delete('/builds/{bid}/slots/{slot}',status_code=204)
def clearslot(bid:int,slot:str,uid=U,db=DB):putslot(bid,slot,{'model_id':None,'source':'auto'},uid,db)
@api.get('/builds/{bid}/summary')
def summary(bid:int,uid=U,db=DB):return build(db,uid,bid)
@api.get('/builds/{bid}/history')
def history(bid:int,days:int=30,uid=U,db=DB):
    owner(db,uid,bid);days=max(1,min(365,days))
    return dict(points=db.execute('select build_id,day,total_new,total_best from build_daily where build_id=%s and day>=current_date-%s order by day',(bid,days)).fetchall(),events=db.execute('select at,label as text,delta from price_event where build_id=%s and at::date>=current_date-%s order by at desc',(bid,days)).fetchall())
@api.get('/models')
def catalog(slot:str='',q:str='',build_id:int|None=None,limit:int=100,offset:int=0,uid=U,db=DB):
    existing={}
    if build_id:
        existing={r['slot']:r['model'] for r in build(db,uid,build_id)['slots'] if r['model']}
    rows=db.execute("select id from model where (slot::text=%s or %s='') and concat_ws(' ',name,array_to_string(aliases,' ')) ilike %s order by (key_specs<>'') desc,name",(slot,slot,'%'+q+'%')).fetchall()
    data=[]
    for r in rows[max(0,offset):max(0,offset)+max(1,min(limit,500))]:
        m=model(db,r['id'])
        checks=slot_checks({**existing,m['slot']:m},m['slot'])
        m['incompatible']=[i for i in checks if blocks_selection(i)]
        m['warnings']=[i for i in checks if not blocks_selection(i)]
        data.append(m)
    return dict(items=data,total=len(rows))
@api.get('/models/{mid}')
def detail(mid:int,uid=U,db=DB):return model(db,mid)
@api.get('/models/{mid}/history')
def modelhistory(mid:int,days:int=30,uid=U,db=DB):
    model(db,mid);return db.execute('select * from model_price_daily where model_id=%s and day>=current_date-%s order by day',(mid,max(1,min(365,days)))).fetchall()
@api.get('/notifications')
def notifications(uid=U,db=DB):return dict(items=db.execute('select * from notification where user_id=%s order by created_at desc limit 200',(uid,)).fetchall(),unread_count=profile(db,uid)['unread_notifications'])
@api.post('/notifications/read-all',status_code=204)
def readall(uid=U,db=DB):db.execute('update notification set read_at=now() where user_id=%s and read_at is null',(uid,))
@api.post('/notifications/{nid}/read',status_code=204)
def read(nid:int,uid=U,db=DB):required(db.execute('update notification set read_at=coalesce(read_at,now()) where id=%s and user_id=%s returning id',(nid,uid)).fetchone())
@api.get('/rules')
def rules(uid=U,db=DB):return db.execute('select * from notification_rule where user_id=%s order by id',(uid,)).fetchall()
def ruledata(db,uid,d):
    scope=d.get('scope');kind=d.get('kind')
    if scope not in ('default','build','model','listing') or kind not in ('build_cheaper','target_reached','below_median','incompatible_swap','search_stale'):fail('Неизвестный тип правила')
    for key in ('build_id','model_id','listing_id'):
        value=d.get(key)
        if value is not None and (type(value) is not int or not 1<=value<2**63):fail(f'{key}: нужен идентификатор')
    if scope!='default' and d.get(scope+'_id') is None:fail(f'{scope}_id: обязательное поле')
    if d.get('build_id') is not None:owner(db,uid,d['build_id'])
    for key in ('threshold_rub','target_price'):
        value=d.get(key)
        if value is not None and (type(value) is not int or not 0<=value<=2000000000):fail(f'{key}: нужна сумма в рублях от 0 до 2 000 000 000')
    pct=d.get('threshold_pct')
    if pct is not None and (type(pct) not in (int,float,Decimal) or not 0<=pct<=100):fail('threshold_pct: нужно число от 0 до 100')
    for key in ('is_enabled','to_telegram'):
        if key in d and type(d[key]) is not bool:fail(f'{key}: нужно логическое значение')
    return [scope,kind,*[d.get(k) for k in ('build_id','model_id','listing_id','threshold_rub','threshold_pct','target_price')],d.get('to_telegram',True),d.get('is_enabled',True)]
@api.post('/rules',status_code=201)
def newrule(d:dict,uid=U,db=DB):return db.execute('insert into notification_rule(user_id,scope,kind,build_id,model_id,listing_id,threshold_rub,threshold_pct,target_price,to_telegram,is_enabled) values(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) returning *',(uid,*ruledata(db,uid,d))).fetchone()
@api.patch('/rules/{rid}')
def patchrule(rid:int,d:dict,uid=U,db=DB):
    r=required(db.execute('select * from notification_rule where user_id=%s and id=%s',(uid,rid)).fetchone())
    return db.execute('update notification_rule set (scope,kind,build_id,model_id,listing_id,threshold_rub,threshold_pct,target_price,to_telegram,is_enabled)=(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) where id=%s returning *',(*ruledata(db,uid,{**r,**d}),rid)).fetchone()
@api.delete('/rules/{rid}',status_code=204)
def delrule(rid:int,uid=U,db=DB):required(db.execute('delete from notification_rule where id=%s and user_id=%s returning id',(rid,uid)).fetchone())
@api.get('/health')
def health(db=DB):return {'status':'ok','db':db.execute('select 1 as ok').fetchone()['ok']==1}
@api.get('/userscript/latest')
def script():return {'version':'0.2.1','install_url':'/assets/avito.user.js'}
attach(api,U,DB)
app.include_router(api)
app.mount('/assets',StaticFiles(directory=ROOT/'web'),name='assets')
@app.get('/')
def home():return RedirectResponse('/LoginDesk.dc.html')
@app.get('/{page}.dc.html')
def screen(page:str):
    path=ROOT/'web'/(page+'.dc.html')
    if not re.fullmatch('[A-Za-z]+',page) or not path.is_file():raise HTTPException(404)
    return FileResponse(path)
