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
