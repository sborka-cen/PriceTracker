'use strict';
const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>Array.from(r.querySelectorAll(s));
const rawPage=document.body.dataset.page, page=rawPage.replace(/Dark$/,''), params=new URLSearchParams(location.search);
if (localStorage.getItem('theme') === 'dark') document.documentElement.dataset.theme = 'dark';
const bid=+params.get('build')||0, mid=+params.get('model')||0, slot=params.get('slot')||'cpu';
const names={cpu:'Процессор',gpu:'Видеокарта',motherboard:'Материнская плата',ram:'Память',storage:'Накопитель',psu:'Блок питания',case:'Корпус',cooler:'Кулер'};
const mobile=matchMedia('(max-width:639px)').matches, phoneMap={LoginDesk:'LoginPhone',Builds:'BuildsPhone',Editor:'EditorPhone',PickDesk:'PickPhone',BuildHistory:'HistoryPhone',NotifDesk:'NotifPhone',Model:'DetailPhone',SettingsDesk:'SettingsPhone',SearchesDesk:'SearchesPhone'};
const photoIndex = fetch('/assets/photos/index.json').then(r=>r.ok?r.json():{}).catch(()=>({}));
async function showPhoto(target, model, large=false) {
    if (!target || !model) return;
    const entry=(await photoIndex)[model.name];
    if (!entry || !target.isConnected) return;
    const image=document.createElement('img');
    image.className=large?'product-photo product-photo-large':'product-photo';
    image.width=image.height=large?150:72;
    image.style.objectFit='contain';
    image.alt='';
    image.loading='lazy';
    image.onerror=()=>image.remove();
    image.src='/assets/photos/'+encodeURIComponent(entry.file);
    target.prepend(image);
}

const specOrder={
    motherboard:['socket','memory','form'], cpu:['socket','tdp'], gpu:['length','tdp'],
    ram:['memory'], psu:['watts'], cooler:['sockets','height'], case:['forms','length','height']
};
function describeModel(m) {
    if (!m) return '';
    const raw=(m.key_specs||'').trim();
    const values=m.specs||{};
    const fields=[];
    for (const key of specOrder[m.slot]||[]) {
        const value=values[key];
        if (value==null) continue;
        const unit=({tdp:' Вт',watts:' Вт',length:' мм',height:' мм'})[key]||'';
        const label=({socket:'Сокет',memory:'Память',form:'Форм-фактор',forms:'Платы',sockets:'Сокеты',
            length:'Длина',height:'Высота',watts:'Мощность',tdp:'TDP'})[key];
        const text=(Array.isArray(value)?value.join(' / '):String(value)).replace(/\bMATX\b/gi,'mATX');
        fields.push(label+' '+text+unit);
    }
    if (!fields.length) return raw;
    if (m.slot!=='motherboard') {
        const known=Object.values(values).flat().map(x=>String(x).toLowerCase());
        for (const part of raw.split(',').map(x=>x.trim()).filter(Boolean)) {
            const bare=part.toLowerCase().replace(/\s*(мм|вт)$/,'');
            if (!known.includes(bare) && !part.startsWith('[')) fields.push(part);
        }
    }
    return fields.join(' · ');
}

function usedNote(used) {
    const count=used?.count||0;
    return count<3?'Для медианы Б/У: '+count+' из 3 частных объявлений за 14 дней':'Частных объявлений за 14 дней: '+count;
}
function link(screen,changes={}){const p=new URLSearchParams(params);for(const [k,v] of Object.entries(changes))if(v==null)p.delete(k);else p.set(k,v);
const dest=mobile&&phoneMap[screen]||screen;return '/'+dest+'.dc.html'+(p.size?'?'+p:'')}
const go=(s,p)=>location.assign(link(s,p)), rub=v=>v==null?'нет цены':Number(v).toLocaleString('ru-RU')+'\u00a0₽', date=v=>v?new Date(v).toLocaleDateString('ru-RU'):'—';
const txt=(n,v)=>{if(n)n.textContent=v??''};
const state={me:null};let timer;
function message(s){document.querySelector('.toast')?.remove();const d=document.createElement('div');d.className='toast';d.setAttribute('role','status');txt(d,s);document.body.append(d);clearTimeout(timer);timer=setTimeout(()=>d.remove(),5500)}
async function api(path,method='GET',data){let res=await fetch('/api/'+path,{method,headers:data?{'Content-Type':'application/json'}:{},body:data?JSON.stringify(data):undefined});
if(res.status===204)return null;let j=await res.json();if(!res.ok){if(res.status===401&&!page.startsWith('Login'))location.replace('/');throw Error(j.message||j.detail||'Ошибка запроса')}return j}
function act(n,fn){if(!n)return;n.onclick=async e=>{e.preventDefault();e.stopPropagation();if(n.dataset.pending)return;n.dataset.pending=1;try{await fn(e)}catch(e){message(e.message)}finally{delete n.dataset.pending}}}
function btn(parent,title,fn){const n=document.createElement('button');n.type='button';n.className='control';txt(n,title);parent.append(n);act(n,fn);return n}
function el(tag,content){const e=document.createElement(tag);txt(e,content);return e}
function findText(selector,text,root=document){return $$(selector,root).find(e=>e.textContent.trim()===text)}
function repl(old,value){for(const node of $$('span,b,a,p,h1,h2,small,button'))if(!node.children.length&&node.textContent.trim()===old)txt(node,value)}
function empty(parent,t){const p=el('p',t);p.className='empty';parent.append(p)}
function fieldDialog(title,fields,submit){const d=el('dialog'),f=el('form');d.append(f);f.append(el('h2',title));let controls={};
for(const [k,label,value,type='text'] of fields){let l=el('label',label);let input=el('input');input.type=type;if(type==='checkbox')input.checked=!!value;else input.value=value??'';l.append(input);f.append(l);controls[k]=input}
const row=el('div');row.className='row-actions';f.append(row);const ok=el('button',title);ok.className='control primary';ok.type='submit';row.append(ok);btn(row,'Отмена',()=>d.close());d.addEventListener('close',()=>d.remove());f.onsubmit=async e=>{e.preventDefault();ok.disabled=true;try{await submit(Object.fromEntries(Object.entries(controls).map(([k,v])=>[k,v.type==='checkbox'?v.checked:v.value])));d.close()}catch(e){message(e.message)}finally{ok.disabled=false}};document.body.append(d);d.showModal();Object.values(controls)[0]?.focus()}
function copy(s){return navigator.clipboard.writeText(s).then(()=>message('Скопировано'))}
const val=(o,key)=>key.split('.').reduce((a,k)=>a?.[k],o);
function bind(node,ctx){
 if(node.nodeType===3){node.nodeValue=node.nodeValue.replace(/{{([\w.]+)}}/g,(_,k)=>val(ctx,k)??'');return}
 if(node.nodeType!==1&&node.nodeType!==11)return;
 if(node.tagName==='TEMPLATE'){
 let key=node.dataset.loop;if(key){for(const entry of val(ctx,key)||[]){let frag=node.content.cloneNode(true),root=frag.firstElementChild;if(root&&entry?.id!=null)root.dataset.key=entry.id;bind(frag,{...ctx,[node.dataset.as]:entry});node.before(frag)}}
 else if(val(ctx,node.dataset.if)){let frag=node.content.cloneNode(true);bind(frag,ctx);node.before(frag)}
 node.remove();return}
 for(const a of Array.from(node.attributes||[]))if(a.value.includes('{{'))node.setAttribute(a.name,a.value.replace(/{{([\w.]+)}}/g,(_,k)=>val(ctx,k)??''));
 for(const child of [...node.childNodes])bind(child,ctx)
}
function nav(){for(let a of $$('a[href]')){let href=a.getAttribute('href'),label=a.textContent.trim(),aria=a.getAttribute('aria-label')||'';
let screen=href.match(/^([A-Za-z]+)\.dc\.html$/)?.[1];if(/^(Сборки|Мои сборки)$/.test(label))screen='Builds';if(/^Уведомления/.test(label)||aria.startsWith('Уведомления'))screen='NotifDesk';if(label==='Настройки'||aria==='Настройки')screen='SettingsDesk';if(/^Импорт/.test(label)||aria==='Импорт')screen='Avito';if(aria==='Назад к сборкам')screen='Builds';if(screen)a.href=link(screen);
if(a.querySelector('span')&&/^Уведомления/.test(label)&&state.me)txt(a.querySelector('span'),state.me.unread_notifications);
}}
function graph(container,points,keys){if(!container)return;const old=$('svg.chart,svg[role=img]',container)||$$('svg',container).find(s=>s.querySelector('polyline'));if(!old)return;
const ns='http://www.w3.org/2000/svg';const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 640 180');svg.classList.add('chart');svg.setAttribute('aria-label','История наблюдений');old.replaceWith(svg);
const add=(tag,attrs,s)=>{let n=document.createElementNS(ns,tag);for(let [k,v] of Object.entries(attrs))n.setAttribute(k,v);if(s)n.textContent=s;svg.append(n)};
const vs=points.flatMap(p=>keys.map(k=>p[k])).filter(x=>x!=null);
if(!vs.length){add('text',{x:20,y:90},'За выбранный период данных нет');return}const lo=Math.min(...vs),hi=Math.max(...vs);
const seriesColors = { total_best: 'var(--foreground)', used_median: 'var(--used)' };
for (const [index, key] of keys.entries()) {
    const color = seriesColors[key] || 'var(--new)';
    const coords = points.map((point, position) => point[key] == null ? null : [
        50 + position * 550 / Math.max(1, points.length - 1),
        140 - (point[key] - lo) * 115 / Math.max(1, hi - lo),
    ]);
    let segment = [];
    function drawSegment() {
        if (segment.length > 1) {
            add('polyline', {
                points: segment.map(point => point.join(',')).join(' '),
                fill: 'none', stroke: color, 'stroke-width': 3,
                'stroke-dasharray': index ? '8 5' : 'none',
            });
        }
        segment = [];
    }
    for (const point of coords) {
        if (!point) { drawSegment(); continue; }
        const [cx, cy] = point;
        add('circle', {cx, cy, r: 3, fill: color});
        segment.push(point);
    }
    drawSegment();
}
add('text',{x:5,y:16},rub(hi));add('text',{x:45,y:173},date(points[0].day));add('text',{x:540,y:173},date(points.at(-1).day))}
async function login(){const form=$('form')||$('section');const tabs=$$('[role=tab]');let reg=page==='LoginDesk';const email=$('input[type=email]')||$('input'),pw=$('input[type=password]');
if(page==='LoginPhone'){email.value='';pw.value=''}let consent=$('input[type=checkbox]');if(!consent){const l=el('label','Согласен с правилами сервиса ');consent=el('input');consent.type='checkbox';l.append(consent);form.append(l)}
let submit=$('a[href*="Builds"]',form)||$$('button',form).find(x=>x.textContent.trim()==='Войти');
if(submit.tagName==='A'){const b=el('button');b.style.cssText=submit.style.cssText;b.style.border='0';submit.replaceWith(b);submit=b}
const confirm=pw.parentElement.cloneNode(true);const cp=$('input',confirm);cp.id='repeat-password';cp.value='';txt($('label',confirm),'Повтор пароля');$('label',confirm)?.setAttribute('for',cp.id);$('span',confirm)?.remove();pw.parentElement.after(confirm);
const draw=()=>{tabs.forEach((v,i)=>{v.setAttribute('aria-selected',String(i===Number(reg)));v.style.background=i===Number(reg)?'var(--card)':'transparent'});consent.closest('label').hidden=!reg;consent.closest('label').style.display=reg?'':'none';confirm.style.display=reg?'':'none';txt(submit,reg?'Создать аккаунт':'Войти');pw.autocomplete=reg?'new-password':'current-password'};
tabs.forEach((v,i)=>act(v,()=>{reg=!!i;draw()}));async function send(){if(!email.value.includes('@'))throw Error('Введите почту');if(reg&&pw.value!==cp.value)throw Error('Пароли различаются');await api('auth/'+(reg?'register':'login'),'POST',{email:email.value,password:pw.value,accept_terms:consent.checked});location.replace(link('Builds',{}))}
act(submit,send);form.onsubmit=e=>{e.preventDefault();send().catch(e=>message(e.message))};act(findText('a','правилами сервиса'),()=>message('Учебный сервис хранит адрес почты и ваши личные сборки. Цены зависят от источников.'));findText('a','Забыли пароль?')?.remove();for(const n of $$('span,p'))if(!n.children.length&&n.textContent.includes('Почта или пароль не подходят'))n.remove();draw()}
function buildForm(mode, build = {}) {
    const duplicate = mode === 'duplicate';
    const creating = mode === 'new';
    const title = duplicate ? 'Дублировать сборку' : creating ? 'Создать сборку' : 'Изменить сборку';
    const fields = [
        ['name', 'Название', duplicate ? build.name.slice(0, 112) + ' — копия' : build.name],
        ['note', 'Заметка', build.note],
        ['budget', 'Бюджет, ₽', build.budget, 'number'],
    ];
    if (duplicate) fields.push(
        ['copy_models', 'Копировать модели', true, 'checkbox'],
        ['copy_sources', 'Копировать источники цен', true, 'checkbox'],
        ['copy_searches', 'Копировать поиски Авито', true, 'checkbox'],
        ['copy_rules', 'Копировать правила', false, 'checkbox'],
    );
    fieldDialog(title, fields, async values => {
        values.name = values.name.trim();
        if (!values.name) throw Error('Введите название сборки');
        values.budget = values.budget === '' ? null : Number(values.budget);
        const path = creating ? 'builds' : 'builds/' + build.id + (duplicate ? '/duplicate' : '');
        const result = await api(path, creating || duplicate ? 'POST' : 'PATCH', values);
        if (!creating && !duplicate && page.startsWith('Builds')) location.reload();
        else go('Editor', {build: result.id, model: null, slot: null});
    });
    const dialog = $('dialog[open]');
    dialog.setAttribute('aria-label', title);
    const [name, note, budget] = $$('input', dialog);
    name.required = true;
    name.maxLength = 120;
    note.maxLength = 1500;
    budget.min = 0;
    budget.max = 2000000000;
    if (mode === 'edit' && page.startsWith('Builds')) {
        const remove = btn($('.row-actions', dialog), 'Удалить', async () => {
            if (!confirm('Удалить сборку «' + build.name + '»?')) return;
            await api('builds/' + build.id, 'DELETE');
            location.reload();
        });
        remove.style.color = 'var(--destructive)';
    }
}
const chip='padding:var(--space-4) var(--space-12);border-radius:var(--radius-pill);font-size:var(--text-small);font-weight:600;';
const examplePriceNote = 'В сравнении есть демонстрационные цены';
async function builds() {
    const list = $('.build-list');
    const template = $('template', list);
    template.remove();
    nav();
    act($('[data-create]'), () => buildForm('new'));
    const status = el('p', 'Загружаем сборки…');
    status.setAttribute('role', 'status');
    list.append(status);
    list.setAttribute('aria-busy', 'true');

    let data;
    try {
        data = await api('builds');
    } catch (error) {
        txt(status, error.message);
        btn(list, 'Повторить загрузку', () => location.reload());
        return;
    } finally {
        list.removeAttribute('aria-busy');
    }
    status.remove();
    if (!data.length) {
        const emptyState = el('section');
        emptyState.className = 'build-empty';
        emptyState.append(el('h2', 'Создайте первую сборку'), el('p', 'Выберите комплектующие, чтобы сравнить стоимость новых и б/у деталей.'));
        list.append(emptyState);
        return;
    }
    list.append(template);
    bind(template, {builds: data.map(build => ({
        ...build,
        best: rub(build.total_best),
        allNew: rub(build.total_new),
        save: rub(build.savings),
        filled: build.filled_slots + ' из 8 слотов',
        compat: build.compat_issues ? 'Замечаний: ' + build.compat_issues : build.filled_slots ? 'Без известных конфликтов' : 'Детали не выбраны',
        trend: build.change_7d == null ? 'Нет истории' : (build.change_7d > 0 ? '+' : '') + rub(build.change_7d),
        updated: ['Изменена ' + date(build.updated_at), build.contains_example_prices ? examplePriceNote : ''].filter(Boolean).join(' · '),
    }))});
    for (const row of $$('[data-key]', list)) {
        const build = data.find(item => item.id === Number(row.dataset.key));
        $('h2 a', row).href = link('Editor', {build: build.id, model: null, slot: null});
        act($('[data-duplicate]', row), () => buildForm('duplicate', build));
        act($('[data-edit]', row), () => buildForm('edit', build));
    }
}
const box=on=>'display:flex;flex-direction:column;gap:var(--space-4);padding:var(--space-12) var(--space-12);border-radius:var(--radius-control);'+(on?'background:var(--new-soft);box-shadow:inset 0 0 0 2px var(--new)':'');
async function editor(){const b=await api('builds/'+bid);const rows=b.slots.map((s,i)=>({id:i+1,slot:names[s.slot],model:s.model?.name||'Выбрать модель',spec:describeModel(s.model),warn:b.compat_issues.filter(x=>x.slots.includes(s.slot)).map(x=>x.text).join(' · '),newLabel:'Новое'+(s.chosen==='new'?', выбрано':''),usedLabel:'Б/у'+(s.chosen==='used'?', выбрано':''),newPrice:rub(s.best_new?.price),usedPrice:rub(s.used?.median),newNote:s.best_new?[s.best_new.shop,s.best_new.origin,date(s.best_new.updated_at)].join(' · '):'Нет предложения',usedNote:s.model?usedNote(s.used):'',newBox:box(s.chosen==='new'),usedBox:box(s.chosen==='used'),searches:s.searches_count?s.searches_count+' поисков':'',badge:s.source,price:rub(b.lines.find(x=>x.slot===s.slot)?.price),other:s.best_new?.origin||''}));
bind($('x-dc'),{slots:rows});nav();txt($('h1'),b.name);let next=$('h1').nextElementSibling;if(next?.tagName==='SPAN')txt(next,b.filled_slots+' из 8 слотов'+(b.note?' · '+b.note:''));
if (b.contains_example_prices) {
    const note = el('p', examplePriceNote);
    note.className = 'price-note';
    const header = $('h1');
    (header.nextElementSibling?.tagName === 'SPAN' ? header.nextElementSibling : header).after(note);
}
const status=$('[role=status]');if(status)status.remove();repl('−2 400 ₽ со вчера: видеокарта в Регарде','Заполнено слотов: '+b.filled_slots+' из 8');
for(const row of $$('[data-key]')){const s=b.slots[+row.dataset.key-1];const a=$('a',row);
if(s.model){
    const title=row.matches('a')?row.children[1]:a;
    showPhoto(title,s.model);
    if(row.matches('a'))title.after(el('small',describeModel(s.model)),el('small',usedNote(s.used)));
}
if(a)a.href=link(s.model?'Model':'PickDesk',{slot:s.slot,model:s.model_id});if(row.matches('a'))row.href=link(s.model?'Model':'PickDesk',{slot:s.slot,model:s.model_id});
const tools=el('div');tools.className='row-actions';(row.firstElementChild||row).append(tools);btn(tools,s.model?'Заменить':'Выбрать',()=>go('PickDesk',{slot:s.slot,model:null}));if(s.model&&row.matches('a'))btn(tools,'Карточка',()=>go('Model',{slot:s.slot,model:s.model_id}));if(s.model){const sel=el('select');sel.className='control';sel.ariaLabel='Источник цены';for(const [k,n] of [['auto','Авто'],['new','Новое'],['used','Б/у']])sel.add(new Option(n,k));sel.value=s.source;sel.onchange=async()=>{try{await api('builds/'+bid+'/slots/'+s.slot,'PUT',{source:sel.value});location.reload()}catch(e){message(e.message)}};tools.append(sel);btn(tools,'Убрать',async()=>{await api('builds/'+bid+'/slots/'+s.slot,'DELETE');location.reload()})}}
const aside=$('aside');if(aside){const groups=[...aside.children];const spans=$$('span',groups[0]);txt(spans[1],rub(b.total_best));txt(spans[2],b.savings==null?'Недостаточно данных':'Экономия '+rub(b.savings)+', '+b.savings_pct+'%');
const pairs=[...groups[1].children];txt(pairs[0].lastElementChild,rub(b.total_new));for(const [i,k,label] of [[1,'new','Новое'],[2,'used','Б/у']]){let ls=b.lines.filter(x=>x.chosen===k);txt(pairs[i].firstElementChild,label+', '+ls.length+' деталей');txt(pairs[i].lastElementChild,ls.some(x=>x.price==null)?'нет цены':rub(ls.reduce((a,x)=>a+x.price,0)))}
groups[2].replaceChildren(el('b','Совместимость'),...((b.compat_issues.length?b.compat_issues.map(x=>x.text):[b.filled_slots?'Конфликтов по известным характеристикам нет':'Выберите детали для проверки']).map(x=>el('span',x))));}
repl('160 240 ₽',rub(b.total_best));repl('−20 480 ₽',rub(b.savings));repl('1 предупреждение','Замечаний: '+b.compat_issues.length);
act($('button[aria-label="Ещё действия"]'),()=>buildForm('edit',b));act(findText('button','Дублировать'),()=>buildForm('duplicate',b));act(findText('button','Скопировать смету'),()=>copy(b.estimate_text));act(findText('button','Открыть итог'),()=>go('SummaryPhone'));btn($('h1').parentElement,'Изменить название и бюджет',()=>buildForm('edit',b))}
async function picker() {
    const search = $('.picker-search input');
    const back = $('.pick-back');
    const count = $('.pick-count');
    const body = $('.pick-table tbody');
    const template = $('template', body);
    template.remove();
    const filters = $$('.pick-filters button');
    const results = $('.pick-table');
    const emptyState = $('.pick-empty');
    const tools = $('.pick-tools');
    txt($('#pick-title'), names[slot] || 'Выбор модели');
    back.href = link('Editor', {build: bid, slot, model: mid || null});
    txt(count, 'Загружаем модели…');
    results.hidden = true;
    tools.hidden = true;
    count.setAttribute('aria-busy', 'true');
    let build, models;
    try {
        const query = new URLSearchParams({slot, build_id: bid, limit: 500});
        const catalog = 'models?' + query;
        let first;
        [build, first] = await Promise.all([api('builds/' + bid), api(catalog)]);
        models = first.items;
        while (models.length < first.total) {
            const next = await api(catalog + '&offset=' + models.length);
            if (!next.items.length) break;
            models.push(...next.items);
        }
    } catch (error) {
        txt(count, error.message);
        btn($('.pick-panel'), 'Повторить загрузку', () => location.reload());
        return;
    } finally {
        count.removeAttribute('aria-busy');
    }
    const selected = build.slots.find(part => part.slot === slot);
    if (!selected) {
        txt(count, 'Такого слота в сборке нет');
        return;
    }
    txt(back, '← ' + build.name);
    back.href = link('Editor', {build: bid, slot, model: selected.model_id});
    tools.hidden = false;
    const compatible = $('[data-filter=compatible]');
    const atx = $('[data-filter=atx]');
    const wifi = $('[data-filter=wifi]');
    atx.hidden = wifi.hidden = slot !== 'motherboard';
    const pressed = button => !button.hidden && button.getAttribute('aria-pressed') === 'true';
    const byId = new Map(models.map(model => [model.id, model]));

    function draw() {
        const term = search.value.trim().toLocaleLowerCase('ru');
        const visible = models.filter(model => {
            const searchable = [model.name, describeModel(model), ...(model.aliases || [])].join(' ').toLocaleLowerCase('ru');
            return searchable.includes(term) && !(pressed(compatible) && model.incompatible.length)
                && (!pressed(atx) || model.specs?.form?.toUpperCase() === 'ATX')
                && (!pressed(wifi) || /wi[ -]?fi/i.test(searchable));
        });
        body.replaceChildren();
        results.hidden = !visible.length;
        emptyState.hidden = !!visible.length;
        txt(count, 'Показано ' + visible.length + ' из ' + models.length);
        const rows = visible.map(model => {
            const incompatible = model.incompatible.length > 0;
            const warnings = model.warnings || [];
            const offer = model.best_new;
            const problems = [...model.incompatible, ...warnings].map(issue => issue.text);
            return {
                id: model.id, name: model.name, spec: describeModel(model),
                level: incompatible ? 'error' : warnings.length ? 'warning' : 'ok',
                compat: problems.join(' · ') || (build.filled_slots ? 'Без известных конфликтов' : ''),
                newPrice: rub(model.price_from), usedPrice: rub(model.used_median),
                origin: offer ? [offer.origin === 'пример каталога' ? 'Пример каталога' : offer.shop, date(offer.updated_at)].join(' · ') : '',
                sample: model.used_median == null ? (model.used.count ? model.used.count + ' из 3 объявлений' : 'Нет объявлений за 14 дней') : model.used.count + ' объявл. · ' + date(model.used.updated_at),
                btn: selected.model_id === model.id ? 'В сборке' : incompatible ? 'Не подходит' : 'Выбрать',
            };
        });
        const copy = template.cloneNode(true);
        body.append(copy);
        bind(copy, {models: rows});
        for (const row of $$('[data-key]', body)) {
            const model = byId.get(Number(row.dataset.key));
            const anchor = $('.model-cell a', row);
            anchor.href = link('Model', {build: bid, slot, model: model.id});
            showPhoto(anchor, model);
            const choose = $('button', row);
            choose.disabled = model.incompatible.length > 0 || selected.model_id === model.id;
            act(choose, async () => {
                choose.disabled = true;
                try {
                    await api('builds/' + bid + '/slots/' + slot, 'PUT', {model_id: model.id, source: 'auto'});
                    go('Editor', {build: bid, slot, model: model.id});
                } catch (error) {
                    choose.disabled = false;
                    throw error;
                }
            });
        }
    }
    search.oninput = draw;
    for (const button of filters) act(button, () => {
        button.setAttribute('aria-pressed', String(!pressed(button)));
        draw();
    });
    act($('[data-reset]'), () => {
        search.value = '';
        for (const button of filters) button.setAttribute('aria-pressed', 'false');
        draw();
        search.focus();
    });
    draw();
}
