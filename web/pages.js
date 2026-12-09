async function product(){const m=await api('models/'+mid),b=bid?await api('builds/'+bid):null;const root=$('x-dc>div');const top=root.children[0];txt($('h1'),m.name);txt($('h1').nextElementSibling,describeModel(m)||'Характеристики уточняются');const crumb=$('a',top);txt(crumb,(b?.name||'Модели')+' · '+names[m.slot]);const cards=root.children[2].children;showPhoto($('h1'),m,true);
const n=m.best_new,u=m.used;txt(cards[0].children[1],rub(n?.price));txt(cards[0].children[2],n?[n.shop,n.origin,date(n.updated_at)].join(' · '):'Нет подтверждённого предложения в наличии');txt(cards[1].children[1],rub(u.median));txt(cards[1].children[2],'Частных б/у объявлений за 14 дней: '+u.count);txt(cards[1].children[3],'Посмотреть объявления');txt(cards[2].children[1],u.count?rub(u.min)+' — '+rub(u.max):'Нет данных');txt(cards[2].children[2],u.count<3?'Для оценки нужны минимум 3 объявления':'По московским объявлениям');
const tb=$('tbody');const proto=$('tr',tb).cloneNode(true);tb.replaceChildren();for(const o of m.offers){const row=proto.cloneNode(true),a=$('a',row);txt(a,o.shop);a.href=o.url;a.target='_blank';a.rel='noopener';txt(row.cells[1],o.in_stock===true?'в наличии':o.in_stock===false?'нет в наличии':'не подтверждено');txt(row.cells[2],date(o.updated_at)+' · '+o.origin);txt(row.cells[3],rub(o.price));tb.append(row)}
const action=$$('button',top);act(action[0],()=>fieldDialog('Создать уведомление',[['price','Целевая цена, ₽',m.price_from??'','number']],async d=>{if(+d.price<1)throw Error('Введите положительную цену');await api('rules','POST',{scope:'model',kind:'target_reached',model_id:mid,target_price:+d.price});message('Уведомление включено')}));
txt(action[1],b?.slots.some(s=>s.model_id===mid)?'В сборке':'Добавить в сборку');act(action[1],async()=>{if(!bid)return go('Builds');await api('builds/'+bid+'/slots/'+m.slot,'PUT',{model_id:mid,source:'auto'});go('Editor')});
const area=$('section[aria-label="История цен"]');async function period(days){let hist=await api('models/'+mid+'/history?days='+days);graph(area,hist,['new_min','used_median']);for(const t of $$('button',area)){t.setAttribute('aria-selected',String(parseInt(t.textContent)===days));act(t,()=>period(parseInt(t.textContent)))}}await period(30);nav()}
async function historyView(){const b=await api('builds/'+bid);repl('Игровая 2026',b.name);let loop=$('template[data-loop]');const orig=loop?.cloneNode(true),area=loop?.parentElement;loop?.remove();
async function period(days){const h=await api('builds/'+bid+'/history?days='+days);const g=$('[aria-label="График"]')||$('x-dc');graph(g,h.points,['total_new','total_best']);if(area){area.querySelectorAll('[data-key],.empty').forEach(e=>e.remove());let t=orig.cloneNode(true);area.append(t);bind(t,{events:h.events.map((e,i)=>({id:i+1,text:e.text,when:date(e.at),d:e.delta==null?'':rub(e.delta)}))});if(!h.events.length)empty(area,'За этот период событий нет')}
for(const t of $$('button').filter(n=>/дней/.test(n.textContent))){t.setAttribute('aria-selected',String(parseInt(t.textContent)===days));act(t,()=>period(parseInt(t.textContent)))}
let first=h.points[0],last=h.points.at(-1);repl('170 100 → 160 240 ₽',rub(first?.total_best)+' → '+rub(last?.total_best));for(const n of $$('span'))if(!n.children.length&&/^(Всё новое:|Лучшее сочетание:|За \d+ дней|−9 860 ₽)/.test(n.textContent)){if(n.textContent.startsWith('Всё новое:'))txt(n,'Всё новое: '+rub(first?.total_new)+' → '+rub(last?.total_new));else if(n.textContent.startsWith('Лучшее сочетание:'))txt(n,'Лучшее сочетание: '+rub(first?.total_best)+' → '+rub(last?.total_best));else if(n.textContent.startsWith('За '))txt(n,'Период: '+days+' дней');else txt(n,first?.total_best!=null&&last?.total_best!=null?rub(last.total_best-first.total_best):'Нет полной цены') }}
await period(30);nav()}
async function summaryView() {
    const build = await api('builds/' + bid);
    const amounts = {};
    for (const [source, label] of [['new', 'Новое'], ['used', 'Б/у']]) {
        const lines = build.lines.filter(line => line.chosen === source);
        amounts[source] = lines.some(line => line.price == null) ? null : lines.reduce((sum, line) => sum + line.price, 0);
        txt($('[data-summary=' + source + '-label]'), label + ' · позиций: ' + lines.length);
        txt($('[data-summary=' + source + ']'), rub(amounts[source]));
    }
    const bar = $('[data-summary=share]');
    if (!build.total_best || amounts.new == null || amounts.used == null) bar.remove();
    else {
        for (const [index, source] of ['new', 'used'].entries()) {
            bar.children[index].style.width = (100 * amounts[source] / build.total_best) + '%';
        }
        bar.setAttribute('aria-label', 'Новое ' + rub(amounts.new) + ', б/у ' + rub(amounts.used));
    }
    txt($('[data-summary=name]'), build.name);
    txt($('[data-summary=best]'), rub(build.total_best));
    txt($('[data-summary=all-new]'), rub(build.total_new));
    const savings = $('[data-summary=savings]');
    if (build.savings > 0) txt(savings, 'Экономия ' + rub(build.savings) + ' · ' + build.savings_pct + '%');
    else savings.remove();
    const freshness = [];
    if (build.oldest_data_at) freshness.push('Самая ранняя цена от ' + date(build.oldest_data_at));
    if (build.contains_example_prices) freshness.push(examplePriceNote);
    txt($('[data-summary=freshness]'), freshness.join(' · '));
    const compatibility = $('section[aria-label="Совместимость"]');
    compatibility.replaceChildren($('h2', compatibility));
    if (!build.compat_issues.length) {
        compatibility.append(el('span', build.filled_slots ? 'Нет известных конфликтов' : 'Выберите детали для проверки'));
    }
    for (const issue of build.compat_issues) {
        const part = build.slots.find(item => item.slot === issue.slots[0]);
        const line = el('p', issue.text + ' ');
        if (part) {
            const edit = el('a', 'Подобрать замену');
            edit.href = link('PickDesk', {slot: part.slot, model: part.model_id});
            line.append(edit);
        }
        compatibility.append(line);
    }
    const root = $('x-dc');
    bind(root, {parts: build.lines.map(line => ({
        model: line.model_name, src: line.chosen ? line.where : 'Нет источника', price: rub(line.price),
        srcStyle: 'color:var(--' + (line.chosen === 'used' ? 'used' : line.chosen === 'new' ? 'new' : 'muted-foreground') + ')',
    }))});
    act(findText('button', 'Скопировать смету'), () => copy(build.estimate_text));
    nav();
}
async function savedSearches(){const rows=await api('builds/'+bid+'/slots/'+slot+'/searches'),b=await api('builds/'+bid);const m=b.slots.find(s=>s.slot===slot)?.model;txt($('h1'),m?.name||names[slot]);txt($('h1').previousElementSibling,b.name+' · '+names[slot]);bind($('x-dc'),{searches:rows.map(r=>({...r,name:r.label,badge:r.is_fresh?'из базы':'обновить',fresh:'Обновление: '+date(r.last_synced_at),ads:'Открыть объявления',box:'display:flex;flex-direction:column;gap:var(--space-8);background:var(--card);border:1px solid var(--border);border-radius:var(--radius-card);padding:var(--space-16)',badgeStyle:chip+'background:var(--muted)'}))});
for(const a of $$('[data-key]')){const r=rows.find(x=>x.id===+a.dataset.key);a.href=link('Ads',{search:r.search_id});const bar=el('div');bar.className='row-actions';a.after(bar);btn(bar,'Переименовать',()=>fieldDialog('Переименовать',[['label','Название',r.label]],async d=>{await api('slot-searches/'+r.id,'PATCH',d);location.reload()}));btn(bar,'Удалить',async()=>{if(confirm('Удалить поиск?')){await api('slot-searches/'+r.id,'DELETE');location.reload()}})}
let input=$('input');txt(input.nextElementSibling,'Ещё можно добавить: '+Math.max(0,5-rows.length));const save=async()=>{await api('builds/'+bid+'/slots/'+slot+'/searches','POST',{url:input.value,label:new URL(input.value).searchParams.get('q')||'Поиск '+names[slot]});location.reload()};btn(input.parentElement,'Сохранить поиск',save);input.onkeydown=e=>{if(e.key==='Enter')save().catch(e=>message(e.message))};nav()}
async function ads(){let b=bid?await api('builds/'+bid):null;const which=mid||b?.slots.find(s=>s.slot===slot)?.model_id,searches=bid?await api('builds/'+bid+'/slots/'+slot+'/searches'):[];let sid=+params.get('search')||0,sort='price',flags=[false,false,true,false];
const filters=$$('[aria-label="Фильтры и сортировка"] button');const pick=$('#ads-search');pick.replaceChildren(new Option('Все поиски','0'),...searches.map(x=>new Option(x.label,x.search_id)));pick.value=sid;
const loop=$('template[data-loop=ads]'),proto=loop.cloneNode(true),area=loop.parentElement;loop.remove();const aside=$('aside');const original=aside.cloneNode(true);let entries=[];
function drawSel(id){const a=entries.find(x=>x.id===id);const s=original.cloneNode(true);$('aside')?.replaceWith(s);if(!a){s.style.display='none';return}const sel={title:a.title,place:a.place||'',price:rub(a.price),delta:a.deviation_pct==null?'':a.deviation_pct+'% к медиане',seller:a.seller_name||'Не указано',seen:'Последнее наблюдение: '+date(a.last_seen_at),more:'',risk:a.reserved?'Объявление забронировано':''};bind(s,{sel});$('svg:has(polyline)',s)?.remove();for(const n of $$('a',s))if(n.textContent.trim()==='Открыть на Авито'){n.href=a.url;n.target='_blank'}else n.remove();
const track=findText('button','Отслеживать',s);txt(track,a.tracked?'Снять отслеживание':'Отслеживать');act(track,async()=>{if(!bid)throw Error('Сначала откройте сборку');await api('builds/'+bid+'/slots/'+slot+'/tracked/'+a.id,a.tracked?'DELETE':'PUT');a.tracked=!a.tracked;drawSel(id)});
for(const [label,k] of [['Это магазин','is_shop'],['Это частник','is_private'],['Снято','removed'],['Другая модель','other_model']])act(findText('button',label,s),async()=>{let data={kind:k};if(k==='other_model'){const models=await api('models?slot='+slot);const v=prompt('Введите ID модели:\n'+models.items.slice(0,30).map(m=>m.id+' · '+m.name).join('\n'));if(!v)return;data.model_id=+v}await api('listings/'+a.id+'/corrections','POST',data);await draw()})}
async function draw(){let data=which||sid?await api((sid?'searches/'+sid:'models/'+which)+'/listings?'+new URLSearchParams({sort,only_private:flags[0],hide_on_order:flags[1],hide_other_cities:flags[2],only_below_market:flags[3]})):{items:[],total:0};entries=data.items;area.querySelectorAll('article,.empty').forEach(n=>n.remove());let t=proto.cloneNode(true);area.append(t);const vm=entries.map(a=>({...a,price:rub(a.price),delta:a.deviation_pct==null?'':a.deviation_pct+'%',kind:a.is_shop===true?'Магазин':a.is_shop===false?'Частник':'Продавец не определён',tags:a.badges,seller:a.seller_name||'',cardStyle:'background:var(--card);border:1px solid var(--border);border-radius:var(--radius-card);padding:var(--space-16);display:grid;gap:var(--space-8)'}));bind(t,{ads:vm});txt($('span',area),'Объявлений: '+data.total);if(!entries.length)empty(area,'Пока нет объявлений по выбранному фильтру. Импортируйте выдачу Авито.');for(let row of $$('article',area))act($('button',row),()=>drawSel(+row.dataset.key));drawSel(entries[0]?.id);txt($('h1').nextElementSibling,'Поисков: '+searches.length+' · Объявлений: '+data.total);txt($('h1').previousElementSibling,b?.slots.find(s=>s.slot===slot)?.model?.name||'К модели')}
filters.forEach((f,i)=>{f.setAttribute('aria-pressed',String(flags[i]));act(f,async()=>{flags[i]=!flags[i];f.setAttribute('aria-pressed',String(flags[i]));await draw()})});pick.onchange=()=>{sid=+pick.value;draw().catch(e=>message(e.message))};$('#ads-sort').onchange=e=>{sort=['price','newest','deviation'][e.target.selectedIndex];draw().catch(e=>message(e.message))};await draw();nav()}
async function importView(){const b=bid?await api('builds/'+bid):null;const frame=$('[role=dialog]'),templates={};for(const t of $$('template[data-if]',frame)){templates[t.dataset.if]=t.cloneNode(true);t.remove()}bind(frame,{steps:['Что откроем','Обновление','Что изменилось'].map(label=>({label}))});txt($('h1').previousElementSibling,b?.name||'Импорт объявлений');const content=el('div');frame.append(content);
async function show(stage,report){content.replaceChildren();const t=templates[stage].cloneNode(true);content.append(t.content.cloneNode(true));
if(stage==='isCheck'){const box=content.firstElementChild, list=box.firstElementChild;let force=false;const refresh=async()=>{const p=b?await api('avito/refresh-plan','POST',{build_id:bid,slot:params.get('slot'),force}):{fresh:[],to_open:[]};list.replaceChildren(...p.fresh.map(r=>el('p',r.label+' · уже обновлено')), ...p.to_open.map(r=>{const a=el('a',r.label+' · открыть поиск');a.href=r.url;a.target='_blank';a.rel='noopener';return a}));if(!list.children.length)empty(list,'Сохранённых поисков нет. Можно вставить объявления из открытой выдачи Авито.');return p};
await refresh();$('input',box).onchange=e=>{force=e.target.checked;refresh()};const buttons=$$('button',box);act(buttons[0],()=>show('isImport'));act(buttons[1],async()=>{const p=await refresh();if(p.to_open.length){content.replaceChildren();let status=el('p');content.append(status);let stop;const stopButton=btn(content,'Остановить',()=>stop?.());stop=runSearchPlan(p.to_open,p.pages_per_search,async packets=>{try{if(packets.length){let r=await api('listings/sync','POST',{kind:'refresh',build_id:bid,searches:packets});await show('isReport',r)}else await show('isImport')}catch(e){message(e.message);await show('isImport')}},(label,n,count)=>txt(status,'Поиск '+n+' из '+count+': '+label+' · ожидаем установленный скрипт'))}else await show('isImport')});const span=box.querySelector(':scope > span');txt(span,'Авито открывается в новой вкладке. Установите скрипт из настроек. При необходимости используйте ручную вставку.')}
if(stage==='isImport'){let ta=$('textarea',content);ta.value='';ta.placeholder='Вставьте JSON из кнопки «Скопировать объявления»';txt(ta.nextElementSibling,'Принимаются архивный формат скрипта и версия 0.2.1. Перед сохранением увидите количество распознанных объявлений.');let buttons=$$('button',content);act(buttons[0],()=>show('isCheck'));act(buttons[1],async()=>{let source;try{source=JSON.parse(ta.value)}catch{throw Error('Вставьте корректный JSON')}let preview=await api('listings/import/preview','POST',source);let wrap=el('div');let overrides={};wrap.append(el('p','Принято: '+preview.ads.length+' · Отклонено: '+preview.rejected.length));let models=await api('models?limit=500');for(const {ad,model} of preview.ads){const lab=el('label',ad.title+' · '+rub(ad.price));let select=el('select');select.className='control';select.add(new Option('Без привязки',''));for(const m of models.items)select.add(new Option(m.name,m.id));select.value=model?.id||'';select.onchange=()=>{overrides[ad.id]=+select.value||null};lab.append(select);wrap.append(lab,el('br'))}content.replaceChildren(wrap);btn(wrap,'Назад',()=>show('isImport'));btn(wrap,'Импортировать',async()=>{const r=await api('listings/sync','POST',{kind:'paste',build_id:bid||undefined,slot,model_overrides:overrides,searches:[source]});await show('isReport',r)})})}
if(stage==='isReport'){const box=content.firstElementChild;box.replaceChildren(el('h2','Что изменилось'));for(const [k,l] of Object.entries({new:'Новые',cheaper:'Подешевели',pricier:'Подорожали',unchanged:'Без изменений',reserved:'Забронированы',not_found:'Отсутствуют в выгрузке',rejected:'Отклонены'})){let a=report[k];box.append(el('b',l+' · '+a.length));for(const e of a.slice(0,6))box.append(el('span',e.listing?e.listing.title+' · '+rub(e.new_price):e.reason))}btn(box,'Вернуться к сборкам',()=>go(bid?'Editor':'Builds'))}nav()}
await show(params.get('paste')?'isImport':'isCheck');let close=$('a[aria-label="Закрыть"]');if(close)close.href=link(bid?'Editor':'Builds')}
