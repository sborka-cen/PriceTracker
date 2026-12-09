"""Исполняет команды контракта в отдельной временной схеме PostgreSQL."""
import sys,os,re,uuid,json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from database import DATA, PORT, boot, conn
from psycopg import sql
from psycopg.conninfo import conninfo_to_dict, make_conninfo

schema = 'check_' + uuid.uuid4().hex
base_dsn = os.environ.get('DATABASE_URL')
if not base_dsn:
    base_dsn = make_conninfo(
        host='127.0.0.1', port=PORT, dbname='postgres', user='priceapp',
        password=(DATA/'db.key').read_text().strip(),
    )
options = conninfo_to_dict(base_dsn).get('options', '')
test_dsn = make_conninfo(base_dsn, options=f'{options} -c search_path={schema}'.strip())
admin = conn()
admin.autocommit = True
admin.execute(sql.SQL('create schema {}').format(sql.Identifier(schema)))
try:
    os.environ['DATABASE_URL'] = test_dsn
    boot()
    from fastapi.testclient import TestClient
    from app import app
    import yaml
    contract=yaml.safe_load((Path(__file__).resolve().parents[1]/'docs/openapi.yaml').read_text(encoding='utf8'));covered=set()
    c=TestClient(app);b=TestClient(app)
    def req(method,path,data=None,status=200,client=None):
        target=client or c;r=target.request(method,'/api'+path,json=data) if data is not None else target.request(method,'/api'+path)
        assert r.status_code==status,(method,path,r.status_code,r.text[:350])
        for route,ops in contract['paths'].items():
            if method.lower() in ops and re.fullmatch(re.sub(r'\{[^}]+\}',r'[^/]+',route),path.split('?')[0]):covered.add((method.lower(),route))
        return r.json() if r.content else None
    get=lambda p,**kw:req('GET',p,**kw)
    post=lambda p,d=None,**kw:req('POST',p,d,**kw)
    put=lambda p,d=None,**kw:req('PUT',p,d,**kw)
    patch=lambda p,d=None,**kw:req('PATCH',p,d,**kw)
    delete=lambda p,**kw:req('DELETE',p,status=204,**kw)
    get('/health');get('/userscript/latest')
    get('/me', status=401)
    for client,name in [(c,'one'),(b,'other')]:post('/auth/register',dict(email=name+'@example.invalid',password='test-strong-password',accept_terms=True),client=client,status=201)
    me=get('/me');patch('/me',dict(avito_pages_per_search=4));post('/me/password',dict(current_password='test-strong-password',new_password='test-changed-password'),status=204)
    patch('/me', {'avito_pages_per_search': 5, 'quiet_hours': {'from': '24:00', 'to': '08:00'}}, status=422)
    assert get('/me')['avito_pages_per_search'] == 4
    post('/auth/logout',status=204);post('/auth/login',dict(email='one@example.invalid',password='test-changed-password'))
    # Configure only a synthetic name to test code issuance. No network calls.
    os.environ['TELEGRAM_BOT_NAME']='test_bot';os.environ['TELEGRAM_BOT_TOKEN']='test-placeholder'
    assert post('/me/telegram/link-code')['code'];delete('/me/telegram')
    build=post('/builds',dict(name='Desktop'),status=201);bp='/builds/'+str(build['id']);assert len(build['slots'])==8;get('/builds');get(bp,client=b,status=404);patch(bp,dict(note='budget'))
    patch(bp, {'name': 'Forbidden edit'}, client=b, status=404)
    get(bp+'/history', client=b, status=404)
    assert get(bp)['name'] == 'Desktop'
    cat=get('/models?slot=cpu');cpu=next(x for x in cat['items'] if x['name']=='AMD Ryzen 7 7800X3D');mid=cpu['id'];mp='/models/'+str(mid);get(mp);get(mp+'/history');sp=bp+'/slots/cpu'
    put(sp,dict(model_id=mid,source='auto'));get(bp);assert get(bp+'/summary')['total_best']==38990
    ryzen=next(x for x in cat['items'] if '9800X3D' in x['name'])
    put(sp,dict(model_id=ryzen['id']))
    boards=get('/models?slot=motherboard&build_id='+str(build['id']))['items']
    board=next(x for x in boards if x['name']=='MSI PRO H610M-E DDR4')
    assert 'AM5 / LGA1700' in board['incompatible'][0]['text']
    mb=bp+'/slots/motherboard'
    put(mb,dict(model_id=board['id']),status=422)
    assert get(bp)['filled_slots']==1
    delete(sp)
    put(mb,dict(model_id=board['id']))
    put(sp,dict(model_id=ryzen['id']),status=422)
    delete(mb)
    put(sp,dict(model_id=mid))
    with conn() as db:db.execute("insert into notification_rule(user_id,scope,kind,threshold_rub) values(%s,'default','build_cheaper',1)",(me['id'],))
    s=post(sp+'/searches',dict(url='https://www.avito.ru/moskva?q=ryzen',label='Ryzen'),status=201)
    get(sp+'/searches');sr='/slot-searches/'+str(s['id']);patch(sr,dict(label='AM5'));assert post('/avito/refresh-plan',dict(build_id=build['id']))['to_open']
    ads=[dict(id=str(90001+i),url='https://www.avito.ru/moskva/test_'+str(90001+i),title=cpu['name']+' б/у',price=10000+i*2000,condition='used',is_shop=False) for i in range(3)]
    payload=dict(version='0.2.1',source='sborka-cen-userscript',searchUrl=s['url'],ads=ads,city='moskva')
    assert len(post('/listings/import/preview',payload)['ads'])==3
    preview = post('/listings/import/preview', {**payload, 'ads': [ads[0], ads[0], {**ads[1], 'price': 0}]})
    assert len(preview['ads']) == 1 and len(preview['rejected']) == 2
    assert get(mp+'/listings')['total'] == 0
    r=post('/listings/sync',dict(build_id=build['id'],kind='paste',searches=[payload]));assert len(r['new'])==3 and get(bp+'/summary')['total_best']==12000
    get('/sync-batches/'+str(r['batch_id']));r2=post('/listings/sync',dict(build_id=build['id'],kind='paste',searches=[payload]));assert len(r2['unchanged'])==3
    assert get(mp+'/listings')['total']==3 and get('/searches/'+str(s['search_id'])+'/listings')['total']==3
    lid=r['new'][0]['listing']['id'];lp='/listings/'+str(lid);get(lp);tp=sp+'/tracked/'+str(lid);put(tp,status=204);delete(tp);post(lp+'/corrections',dict(kind='is_shop'))
    assert get(mp)['used_median'] is None
    history=get(bp+'/history');assert history['points'] and history['events']
    ns=get('/notifications');assert ns['unread_count']>=1;post('/notifications/'+str(ns['items'][0]['id'])+'/read',status=204);post('/notifications/read-all',status=204)
    rule=post('/rules',dict(scope='model',model_id=mid,kind='target_reached',target_price=20000),status=201);rp='/rules/'+str(rule['id'])
    for _ in range(2):
        post(lp+'/corrections', {'kind': 'is_private'})
    assert sum(n['kind'] == 'target_reached' for n in get('/notifications')['items']) == 1
    assert not next(r for r in get('/rules') if r['id'] == rule['id'])['is_enabled']
    patch(rp, {'is_enabled': False});delete(rp)
    dup=post(bp+'/duplicate',dict(name='Copy',copy_models=True,copy_sources=True,copy_searches=True,copy_rules=False),status=201);assert dup['filled_slots']==1 and dup['slots'][0]['searches_count']==1
    delete(sr);delete(sp);assert get(bp)['filled_slots']==0;delete(bp)
    expected={(m,k) for k,v in contract['paths'].items() for m in v if m in ('get','put','post','patch','delete')};assert expected==covered,expected-covered
    print('PASS',len(covered),'contract method/path combinations; 8 slots, auth isolation, import deduplication, median, history, alerts, copy and CRUD')
finally:
    admin.execute(sql.SQL('drop schema {} cascade').format(sql.Identifier(schema)));admin.close()
