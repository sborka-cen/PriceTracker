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
    guest_client = TestClient(app)
    guest = post('/auth/guest', client=guest_client)
    assert guest['is_guest'] and guest['email'] is None
    assert post('/auth/guest', client=guest_client)['id'] == guest['id']
    guest_build = post('/builds', {'name': 'Guest PC'}, client=guest_client, status=201)
    guest_build_path = '/builds/' + str(guest_build['id'])
    visitor = TestClient(app)
    post('/auth/guest', client=visitor)
    get(guest_build_path, client=visitor, status=404)
    post('/auth/logout', client=visitor, status=204)
    get('/me', client=visitor, status=401)
    details = dict(email='guest@example.invalid', password='saved-guest-account', accept_terms=True, upgrade_guest=True)
    post('/auth/register', details, client=visitor, status=401)
    account = post('/auth/register', details, client=guest_client, status=201)
    assert account['id'] == guest['id'] and not account['is_guest']
    assert not post('/auth/guest', client=guest_client)['is_guest']
    post('/auth/logout', client=guest_client, status=204)
    post('/auth/login', details, client=guest_client)
    assert get(guest_build_path, client=guest_client)['name'] == 'Guest PC'
    for client,name in [(c,'one'),(b,'other')]:post('/auth/register',dict(email=name+'@example.invalid',password='test-strong-password',accept_terms=True),client=client,status=201)
    me=get('/me');patch('/me',dict(avito_pages_per_search=4));post('/me/password',dict(current_password='test-strong-password',new_password='test-changed-password'),status=204)
    patch('/me', {'avito_pages_per_search': 5, 'quiet_hours': {'from': '24:00', 'to': '08:00'}}, status=422)
    assert get('/me')['avito_pages_per_search'] == 4
    patch('/me', {'avito_pages_per_search': 5, 'quiet_hours': []}, status=422)
    assert get('/me')['avito_pages_per_search'] == 4
    assert c.patch('/api/me', json={'avito_pages_per_search': 5}, headers={'Origin': 'http://testserver'}).status_code == 200
    assert c.patch('/api/me', json={'avito_pages_per_search': 6}, headers={'Origin': 'https://testserver'}).status_code == 403
    assert get('/me')['avito_pages_per_search'] == 5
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
    assert get(bp+'/summary')['contains_example_prices']
    assert 'демонстрационные цены' in get(bp+'/summary')['estimate_text']
    events_before = get(bp+'/history')['events']
    put(sp, {'model_id': mid, 'source': 'auto'})
    put(sp, {'model_id': []}, status=422)
    assert get(bp+'/history')['events'] == events_before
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
    with conn() as db:
        db.execute("insert into notification_rule(user_id,scope,kind,threshold_rub,to_telegram) values(%s,'default','build_cheaper',1,false)",(me['id'],))
    s=post(sp+'/searches',dict(url='https://www.avito.ru/moskva?q=ryzen',label='Ryzen'),status=201)
    get(sp+'/searches');sr='/slot-searches/'+str(s['id']);patch(sr,dict(label='AM5'));assert post('/avito/refresh-plan',dict(build_id=build['id']))['to_open']
    ads=[dict(id=str(90001+i),url='https://www.avito.ru/moskva/test_'+str(90001+i),title=cpu['name']+' б/у',price=10000+i*2000,condition='used',is_shop=False) for i in range(3)]
    payload=dict(version='0.2.1',source='sborka-cen-userscript',searchUrl=s['url'],ads=ads,city='moskva')
    assert len(post('/listings/import/preview',payload)['ads'])==3
    preview = post('/listings/import/preview', {**payload, 'ads': [ads[0], ads[0], {**ads[1], 'price': 0}]})
    assert len(preview['ads']) == 1 and len(preview['rejected']) == 2
    assert get(mp+'/listings')['total'] == 0
    invalid_row = {**ads[0], 'id': '90100', 'snippet': ['текст']}
    assert len(post('/listings/import/preview', {**payload, 'ads': [*ads, invalid_row]})['rejected']) == 1
    post('/listings/sync', {'searches': [{**payload, 'ads': None}]}, status=422)
    post('/listings/sync', {'searches': [{**payload, 'ads': [None] * 1001}]}, status=413)
    post('/listings/sync', {'build_id': build['id'], 'searches': [payload]}, client=b, status=404)
    r=post('/listings/sync',dict(build_id=build['id'],kind='paste',searches=[payload]));assert len(r['new'])==3 and get(bp+'/summary')['total_best']==12000
    report_path = '/sync-batches/'+str(r['batch_id'])
    get(report_path);get(report_path,client=b,status=404)
    r2=post('/listings/sync',dict(build_id=build['id'],kind='paste',searches=[payload]));assert len(r2['unchanged'])==3
    search_path = '/searches/'+str(s['search_id'])+'/listings'
    get(search_path,client=b,status=404)
    assert get(mp+'/listings')['total']==3 and get(search_path)['total']==3
    lid=r['new'][0]['listing']['id'];lp='/listings/'+str(lid)
    assert len(get(lp)['history']) == 1
    assert not get('/notifications')['items']
    put(sp, {'source': 'used'})
    temporary_price = {**payload, 'ads': [{**ads[0], 'price': 11000}, *ads[1:]]}
    lower_median = {**payload, 'ads': [ads[0], {**ads[1], 'price': 10500}, ads[2]]}
    post('/listings/sync', {'searches': [temporary_price, lower_median]})
    assert [entry['price'] for entry in get(lp)['history']] == [10000]
    assert get(bp+'/summary')['total_best'] == 10500
    assert get(bp+'/summary')['contains_example_prices']
    assert any(event['kind'] == 'build_cheaper' and '1500' in event['text'] for event in get('/notifications')['items'])
    first_change = {**payload, 'ads': [{**ads[0], 'price': 11000}, *ads[1:]]}
    last_change = {**payload, 'ads': [{**ads[0], 'price': 11500}, *ads[1:]]}
    post('/listings/sync', {'searches': [first_change, last_change]})
    listing = get(lp)
    assert [entry['price'] for entry in listing['history']] == [10000, 11500]
    assert listing['price'] == 11500
    post('/listings/sync', {'searches': [last_change], 'model_overrides': {ads[0]['id']: None}})
    assert get(lp)['model_id'] is None
    post('/listings/sync', {'searches': [last_change], 'model_overrides': {ads[0]['id']: mid}})
    assert get(lp)['model_id'] == mid
    tp=sp+'/tracked/'+str(lid);put(tp,status=204);delete(tp);post(lp+'/corrections',dict(kind='is_shop'))
    assert get(mp)['used_median'] is None
    history=get(bp+'/history');assert history['points'] and history['events']
    ns=get('/notifications');assert ns['unread_count']>=1;post('/notifications/'+str(ns['items'][0]['id'])+'/read',status=204);post('/notifications/read-all',status=204)
    assert post('/rules', {'scope':'default','kind':'below_median','threshold_pct':[]}, status=422)['message'].startswith('threshold_pct')
    post('/rules', {'scope':'default','kind':'build_cheaper','to_telegram':'false'}, status=422)
    post('/rules', {'scope':'model','kind':'target_reached','model_id':None}, status=422)
    from types import SimpleNamespace
    from unittest.mock import Mock
    from pricing import notification_payload
    from worker import send_notifications
    bot = Mock()
    bot.post.return_value = SimpleNamespace(json=lambda: {'ok':True})
    with conn() as db:
        db.execute('update app_user set tg_chat_id=%s where id=%s',(101,me['id']))
        rows=db.execute("select id,to_telegram from notification_rule where user_id=%s and kind='build_cheaper'",(me['id'],)).fetchall()
        opted_out=next(row for row in rows if not row['to_telegram'])
        opted_in=next(row for row in rows if row['to_telegram'])
        for label, matched in [('Только на сайте', [opted_out]), ('С отправкой', [opted_in]), ('Старое уведомление', [])]:
            db.execute("insert into notification(user_id,kind,text,payload) values(%s,'build_cheaper',%s,%s)",(me['id'],label,notification_payload(matched)))
        db.execute("update notification set tg_sent_at=now() where user_id=%s and build_id is not null",(me['id'],))
        send_notifications(db,bot,'mock://')
        send_notifications(db,bot,'mock://')
    bot.post.assert_called_once_with('mock://sendMessage',json={'chat_id':101,'text':'С отправкой'})
    rule=post('/rules',dict(scope='model',model_id=mid,kind='target_reached',target_price=20000),status=201);rp='/rules/'+str(rule['id'])
    for _ in range(2):
        post(lp+'/corrections', {'kind': 'is_private'})
    assert sum(n['kind'] == 'target_reached' for n in get('/notifications')['items']) == 1
    assert not next(r for r in get('/rules') if r['id'] == rule['id'])['is_enabled']
    patch(rp, {'is_enabled': False});delete(rp)
    dup=post(bp+'/duplicate',dict(name='Copy',copy_models=True,copy_sources=True,copy_searches=True,copy_rules=False),status=201);assert dup['filled_slots']==1 and dup['slots'][0]['searches_count']==1
    with conn() as db:
        for kind in ('gpu', 'motherboard', 'ram', 'storage', 'psu', 'case', 'cooler'):
            for index in range(4):
                sid = db.execute('insert into avito_search(norm_url) values(%s) returning id', (f'https://www.avito.ru/moskva?q=test-{kind}-{index}',)).fetchone()['id']
                db.execute('insert into build_slot_search(build_id,slot,search_id,label) values(%s,%s,%s,%s)', (build['id'], kind, sid, kind))
    build_count = len(get('/builds'))
    post(bp+'/duplicate', {'name': 'Сверх лимита', 'copy_searches': True}, status=422)
    assert len(get('/builds')) == build_count
    delete(sr);delete(sp);assert get(bp)['filled_slots']==0;delete(bp)
    from collector import parse
    shop_html = '<h1>Тестовая деталь</h1><meta itemprop="price" content="2000"><span itemprop="availability">Нет в наличии</span>'
    assert parse(shop_html, 'regard') == ('Тестовая деталь', 2000, False)
    from pricing import issues
    from specs import read_specs
    mini_itx_html = '<table><tr><th>Форм-фактор</th><td>Mini-ITX</td></tr></table>'
    parts = {slot: {'specs': read_specs(mini_itx_html, slot, '')} for slot in ('motherboard','case')}
    assert all(part['specs'] for part in parts.values())
    assert issues(parts) == []
    expected={(m,k) for k,v in contract['paths'].items() for m in v if m in ('get','put','post','patch','delete')};assert expected==covered,expected-covered
    print('PASS',len(covered),'contract method/path combinations; 8 slots, auth isolation, import deduplication, median, history, alerts, copy and CRUD')
finally:
    admin.execute(sql.SQL('drop schema {} cascade').format(sql.Identifier(schema)));admin.close()
