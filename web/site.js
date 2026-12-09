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

function partFields(model) {
    const offer = model.best_new;
    const used = model.used;
    const count = used.count;
    const sample = count < 3 ? 'Объявлений для медианы: ' + count + ' из 3' : count + ' объявл.' + (count < 5 ? ' · мало данных' : '');
    return {
        slot: names[model.slot], model: model.name, spec: describeModel(model),
        newPrice: offer ? rub(offer.price) : 'Нет цены',
        newNote: offer ? [offer.shop, offer.origin, date(offer.updated_at)].join(' · ') : 'Нет предложения в наличии',
        usedPrice: used.median == null ? 'Нет цены' : rub(used.median),
        usedNote: ['Авито', sample + ' за 14 дней', used.updated_at && date(used.updated_at)].filter(Boolean).join(' · ')
    };
}

async function partPhoto(card, model) {
    const frame = $('.part-photo', card);
    const entry = (await photoIndex)[model.name];
    if (!entry || !frame.isConnected) return;
    const img = new Image();
    img.alt = model.name;
    img.onload = () => frame.replaceChildren(img);
    img.src = '/assets/photos/' + encodeURIComponent(entry.file);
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
function login(upgrade = false) {
    const form = $('#auth-form');
    const email = $('#auth-email'), password = $('#auth-password'), repeat = $('#repeat-password');
    const consent = form.elements.consent, submit = $('button[type=submit]', form);
    const guest = $('[data-guest]'), error = $('#auth-error');
    const tabs = $$('.auth-tabs [role=tab]');
    let registration, pending = false;
    function feedback(text = '') {
        txt(error, text);
        error.hidden = !text;
    }
    function draw(isRegistration) {
        registration = isRegistration;
        feedback();
        tabs.forEach((tab, i) => {
            const selected = i === Number(registration);
            tab.setAttribute('aria-selected', String(selected));
            tab.tabIndex = selected ? 0 : -1;
            if (selected) form.setAttribute('aria-labelledby', tab.id);
        });
        $$('[data-register]', form).forEach(n => n.hidden = !registration);
        repeat.disabled = consent.disabled = !registration;
        repeat.required = consent.required = registration;
        repeat.setCustomValidity('');
        password.autocomplete = registration ? 'new-password' : 'current-password';
        if (registration) {
            password.minLength = 10;
            password.maxLength = 256;
            password.setAttribute('aria-describedby', 'password-hint');
        } else {
            for (const attr of ['minlength', 'maxlength', 'aria-describedby']) password.removeAttribute(attr);
        }
        txt(submit, registration ? 'Создать аккаунт' : 'Войти');
    }
    tabs.forEach((tab, i) => {
        tab.onclick = () => draw(!!i);
        tab.onkeydown = event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - i;
            draw(!!next);
            tabs[next].focus();
        };
    });
    async function enter(route, data) {
        if (pending) return;
        pending = true;
        feedback();
        for (const button of [submit, guest, ...tabs]) button.disabled = true;
        try {
            await api('auth/' + route, 'POST', data);
            location.replace(link('Builds', {build: null, model: null, slot: null, search: null, upgrade: null}));
        } catch (e) {
            feedback(e.message);
            pending = false;
            for (const button of [submit, guest, ...tabs]) button.disabled = false;
        }
    }
    form.oninput = () => {
        repeat.setCustomValidity('');
        feedback();
    };
    form.onsubmit = event => {
        event.preventDefault();
        if (registration && repeat.value !== password.value) {
            repeat.setCustomValidity('Пароли различаются');
            repeat.reportValidity();
            return;
        }
        const data = {email: email.value.trim(), password: password.value};
        if (registration) Object.assign(data, {accept_terms: consent.checked, upgrade_guest: upgrade});
        enter(registration ? 'register' : 'login', data);
    };
    guest.onclick = () => enter('guest');
    act($('[data-terms]'), () => $('#service-terms').showModal());
    if (upgrade) {
        $('.auth-tabs').hidden = true;
        $('.auth-guest').hidden = true;
        const title = el('h2', 'Сохранить гостевые сборки');
        form.before(title);
        const back = el('a', 'Вернуться к сборкам');
        back.href = link('Builds', {upgrade: null});
        form.after(back);
    }
    draw(upgrade || page === 'LoginDesk');
}
function buildForm(mode,b={}){const dup=mode==='duplicate',create=mode==='new';const title=dup?'Дублировать сборку':create?'Создать сборку':'Изменить сборку';fieldDialog(title,[['name','Название',dup?b.name+' — копия':b.name||''],['note','Заметка',b.note],['budget','Бюджет, ₽',b.budget,'number'],...(dup?[['copy_models','Копировать модели',true,'checkbox'],['copy_sources','Копировать источники цен',true,'checkbox'],['copy_searches','Копировать поиски Авито',true,'checkbox'],['copy_rules','Копировать правила',false,'checkbox']]:[])],async d=>{let r=await api(dup?'builds/'+b.id+'/duplicate':create?'builds':'builds/'+b.id,create||dup?'POST':'PATCH',{...d,budget:d.budget?+d.budget:null});go('Editor',{build:r.id,model:null})})}
const chip='padding:var(--space-4) var(--space-12);border-radius:var(--radius-pill);font-size:var(--text-small);font-weight:600;';
const examplePriceNote = 'В сравнении есть демонстрационные цены';
async function builds(){let data=await api('builds');$('section[aria-label="Дублировать сборку"]')?.remove();
bind($('x-dc'),{builds:data.map(b=>({...b,best:rub(b.total_best),allNew:rub(b.total_new),filled:b.filled_slots+' из 8 слотов',compat:b.compat_issues?b.compat_issues+' замечаний':'Без замечаний',compatStyle:chip+'background:var(--down-soft)',save:'экономия '+rub(b.savings),trend:b.change_7d==null?'нет истории':rub(b.change_7d),sub:[b.note,b.contains_example_prices?examplePriceNote:null].filter(Boolean).join(' · '),trendStyle:'color:var(--muted-foreground)'}))});nav();const h=$('h1');if(h.nextElementSibling?.tagName==='SPAN')txt(h.nextElementSibling,data.length+' сборок. Суммы пересчитываются при обновлении цен.');
let plus=findText('button','Создать сборку')||$('button[aria-label*="оздать"]')||$('a[aria-label*="оздать"]');if(!plus)plus=btn(h.parentElement,'Создать сборку',()=>buildForm('new'));act(plus,()=>buildForm('new'));
for(const row of $$('[data-key]')){let b=data.find(x=>x.id===+row.dataset.key);const a=row.matches('a')?row:$('a',row);if(a)a.href=link('Editor',{build:b.id,model:null});act($('button[aria-label^="Дублировать"]',row),()=>buildForm('duplicate',b));act($('button[aria-label^="Ещё"],button[aria-label^="Действия"]',row),()=>fieldDialog('Изменить сборку',[['name','Название',b.name],['note','Заметка',b.note],['delete','Удалить эту сборку',false,'checkbox']],async d=>{if(d.delete){if(!confirm('Удалить «'+b.name+'»?'))return;await api('builds/'+b.id,'DELETE')}else await api('builds/'+b.id,'PATCH',d);location.reload()}))}
if(!data.length)empty($('main')||h.parentElement,'Создайте первую сборку, затем выберите комплектующие.')}
async function editor() {
    const b = await api('builds/' + bid);
    const rows = b.slots.map(s => {
        const context = {build: bid, slot: s.slot, model: s.model_id, search: null};
        return {
            id: s.slot, key: s.slot, slot: names[s.slot], filled: !!s.model, empty: !s.model,
            ...(s.model && partFields(s.model)),
            href: link('Model', context), pick: link('PickDesk', {...context, model: null}),
            ads: link('SearchesDesk', context), searches: s.searches_count,
            warn: b.compat_issues.filter(x => x.slots.includes(s.slot)).map(x => x.text).join(' · '),
            newChoice: s.chosen === 'new' ? ' · в расчёте' : '', usedChoice: s.chosen === 'used' ? ' · в расчёте' : '',
            isNew: String(s.source === 'new'), isUsed: String(s.source === 'used'), isAuto: String(s.source === 'auto')
        };
    });
    bind($('x-dc'), {slots: rows});
    nav();
    const title = $('h1');
    txt(title, b.name);
    const count = b.filled_slots + ' из ' + b.slots.length;
    const subtitle = title.nextElementSibling;
    if (subtitle?.tagName === 'SPAN') txt(subtitle, [count + ' слотов', b.note].filter(Boolean).join(' · '));
    if (b.contains_example_prices) {
        const note = el('p', examplePriceNote);
        note.className = 'price-note';
        (subtitle?.tagName === 'SPAN' ? subtitle : title.parentElement).after(note);
    }
    txt($('[data-total-label]'), 'По выбранным деталям · ' + count);
    $('[role=status]')?.remove();
    for (const card of $$('[data-slot]')) {
        const s = b.slots.find(item => item.slot === card.dataset.slot);
        if (!s.model) continue;
        partPhoto(card, s.model);
        const path = 'builds/' + bid + '/slots/' + s.slot;
        const buttons = $$('[data-source]', card);
        for (const button of buttons) {
            act(button, async () => {
                if (button.dataset.source === s.source) return;
                buttons.forEach(n => n.disabled = true);
                try {
                    await api(path, 'PUT', {source: button.dataset.source});
                    location.reload();
                } catch (error) {
                    buttons.forEach(n => n.disabled = false);
                    button.focus();
                    throw error;
                }
            });
        }
        act($('[data-remove]', card), () => fieldDialog('Убрать «' + s.model.name + '»?', [], async () => {
            await api(path, 'DELETE');
            location.reload();
        }));
    }
    const total = b.total_best == null ? 'Нет полной цены' : rub(b.total_best);
    const aside = $('aside');
    if (aside) {
        const [summary, breakdown, compatibility] = aside.children;
        txt(summary.children[1], total);
        const saving = summary.children[2];
        saving.hidden = !b.savings;
        txt(saving, b.savings ? 'Экономия ' + rub(b.savings) + ', ' + b.savings_pct + '%' : '');
        txt(breakdown.children[0].lastElementChild, rub(b.total_new));
        for (const [index, key, label] of [[1, 'new', 'Новое'], [2, 'used', 'Б/у']]) {
            const lines = b.lines.filter(line => line.chosen === key);
            const pair = breakdown.children[index];
            txt(pair.firstElementChild, label + ' · ' + lines.length + ' из ' + b.filled_slots);
            txt(pair.lastElementChild, lines.some(line => line.price == null) ? 'Нет цены' :
                rub(lines.reduce((sum, line) => sum + line.price, 0)));
        }
        const issues = b.compat_issues.map(issue => issue.text);
        if (!issues.length) issues.push(b.filled_slots ? 'Конфликтов по известным характеристикам нет' : 'Выберите детали для проверки');
        compatibility.replaceChildren(el('b', 'Совместимость'), ...issues.map(issue => el('span', issue)));
    }
    repl('160 240 ₽', total);
    repl('−20 480 ₽', b.savings ? 'Экономия ' + rub(b.savings) : '');
    repl('1 предупреждение', 'Замечаний: ' + b.compat_issues.length);
    const more = $('button[aria-label="Ещё действия"]');
    act(more, () => buildForm('edit', b));
    act(findText('button', 'Дублировать'), () => buildForm('duplicate', b));
    act(findText('button', 'Скопировать смету'), () => copy(b.estimate_text));
    act(findText('button', 'Открыть итог'), () => go('SummaryPhone'));
    if (!more) btn(title.parentElement, 'Изменить название и бюджет', () => buildForm('edit', b));
}
async function picker(){let data=await api('models?slot='+slot+'&limit=500&build_id='+bid),b=await api('builds/'+bid),selection=b.slots.find(x=>x.slot===slot);const q=$('input[type=search]')||$('input');q.value='';txt($('h1'),names[slot]);repl('Игровая 2026',b.name);for(const n of $$('span,p'))if(!n.children.length&&n.textContent.includes('Процессор Ryzen 7'))txt(n,'Сравнение с выбранными компонентами сборки');
const template=$('template[data-loop=models]'),parent=template.parentElement;let orig=template.cloneNode(true);template.remove();const filters=$$('button[aria-pressed]');const flags=filters.map(f=>f.getAttribute('aria-pressed')==='true');function draw(){parent.querySelectorAll('[data-key],.empty').forEach(e=>e.remove());const ms=data.items.filter(m=>[m.name,m.key_specs,...(m.aliases||[])].join(' ').toLowerCase().includes(q.value.toLowerCase())&&(!flags[0]||(!m.incompatible.length&&!m.warnings?.length))&&(!flags[1]||m.specs.form==='ATX')&&(!flags[2]||/wi.?fi/i.test(m.name+' '+m.key_specs)));let t=orig.cloneNode(true);parent.append(t);bind(t,{models:ms.map(m=>({id:m.id,name:m.name,spec:describeModel(m),newPrice:rub(m.price_from),usedPrice:rub(m.used_median),compat:[...m.incompatible,...(m.warnings||[])].map(x=>x.text).join('; ')||'Нет известных конфликтов',compatStyle:chip+'color:'+(m.incompatible.length?'var(--up)':m.warnings?.length?'var(--used)':'var(--down)'),btn:selection.model_id===m.id?'Выбрана':m.incompatible.length?'Недоступно':'Выбрать',btnStyle:'padding:var(--space-8) var(--space-16);border:0;border-radius:var(--radius-control);background:var(--primary);color:var(--primary-foreground)',row:'border-top:1px solid var(--muted)'}))});for(let r of $$('[data-key]',parent)){const id=+r.dataset.key;showPhoto($('td a',r)||$('span',r),ms.find(m=>m.id===id));for(const a of $$('a',r))a.href=link('Model',{model:id});const button=$('button',r);if(ms.find(m=>m.id===id)?.incompatible.length){button.disabled=true;button.style.opacity='.5';continue}act(button||r,async()=>{await api('builds/'+bid+'/slots/'+slot,'PUT',{model_id:id,source:'auto'});go('Editor')})}if(!ms.length)empty(parent,'Подходящих моделей не найдено')}
q.oninput=draw;
filters.forEach((f,i)=>{
    if(i>0&&slot!=='motherboard')f.hidden=true;
    act(f,()=>{
        flags[i]=!flags[i];
        f.setAttribute('aria-pressed',String(flags[i]));
        f.style.background=flags[i]?'var(--primary)':'var(--card)';
        f.style.color=flags[i]?'var(--primary-foreground)':'var(--foreground)';
        f.style.borderColor=flags[i]?'var(--primary)':'var(--border)';
        draw();
    });
});
const suggest=findText('a','Предложить модель');if(suggest)txt(suggest.parentElement,'В категории моделей: '+data.total);draw();nav()}

