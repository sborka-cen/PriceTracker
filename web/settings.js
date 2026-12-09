async function notifyView(){let data=await api('notifications'),loop=$('template[data-loop]'),orig=loop.cloneNode(true),root=loop.parentElement;loop.remove();let group=0;const classes=[null,['build_cheaper','target_reached'],['below_median','search_stale'],['incompatible_swap']];
function draw(){root.querySelectorAll('[data-key],.empty').forEach(n=>n.remove());let t=orig.cloneNode(true);root.append(t);let rows=data.items.filter(r=>!group||classes[group].includes(r.kind));bind(t,{items:rows.map(r=>({...r,title:r.read_at?'Прочитано':'Новое уведомление',when:date(r.created_at),where:r.build_id?'Сборка №'+r.build_id:'Каталог',channel:'на сайте',href:link(r.build_id?'Editor':r.model_id?'Model':'Builds',{build:r.build_id,model:r.model_id}),box:'display:flex;gap:var(--space-16);background:var(--card);border:1px solid var(--border);padding:var(--space-16);border-radius:var(--radius-card)',dot:'background:'+(r.read_at?'transparent':'var(--new)')+';width:8px;height:8px;border-radius:var(--radius-round)'}))});for(const a of $$('[data-key]',root))act(a,async()=>{await api('notifications/'+a.dataset.key+'/read','POST');location.assign(a.href)});if(!rows.length)empty(root,'Уведомлений пока нет');const sub=$('h1').nextElementSibling;if(sub?.tagName==='SPAN')txt(sub,'Непрочитанных: '+data.unread_count)}
$$('button[aria-pressed]').forEach((n,i)=>act(n,()=>{group=i;$$('button[aria-pressed]').forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));draw()}));act(findText('button','Прочитать все'),async()=>{await api('notifications/read-all','POST');location.reload()});draw();nav()}
async function settings(){const u=state.me,rules=await api('rules');const get=k=>rules.find(r=>r.kind===k&&r.scope==='default');const pages=$('#sd-pages'),amount=$('#sd-drop'),below=$('#sd-below'),unit=$('select'),checks=$$('section[aria-label="Правила уведомлений"] input[type=checkbox]'),tg=$('section[aria-label=Telegram]');pages.value=u.avito_pages_per_search;let drop=get('build_cheaper');amount.value=drop?.threshold_rub??drop?.threshold_pct??1000;unit.selectedIndex=drop?.threshold_pct!=null?1:0;below.value=get('below_median')?.threshold_pct??15;checks[0].checked=!!get('incompatible_swap')?.is_enabled;checks[1].checked=!!u.quiet_hours;repl('email@example.ru',u.is_guest ? 'Гостевой режим' : u.email);repl('установлен, 0.2.0',u.userscript?'Последний импорт: '+(u.userscript.version||u.userscript):'Импорт со скриптом ещё не выполнялся');
const install=findText('a','Как установить или обновить');install.href='/assets/avito.user.js';txt(install,'Установить скрипт для Tampermonkey');
act($('[aria-label="Меньше страниц"]'),()=>pages.value=Math.max(1,+pages.value-1));act($('[aria-label="Больше страниц"]'),()=>pages.value=Math.min(10,+pages.value+1));const linkBtn=$('a',tg),code=findText('span','K7M-24Q');txt(code,'—');let linkCode='';act($('button',tg),async()=>{if(!linkCode)throw Error('Сначала получите код привязки');await copy(linkCode)});
if(u.telegram){txt($('h2',tg).nextElementSibling,'Привязан '+(u.telegram.username||''));txt(linkBtn,'Отвязать Telegram');act(linkBtn,async()=>{await api('me/telegram','DELETE');location.reload()})}else{txt(linkBtn,'Получить код привязки');act(linkBtn,async()=>{let r=await api('me/telegram/link-code','POST');linkCode=r.code;txt(code,r.code);let a=el('a','Открыть бота');a.href=r.bot_url;a.target='_blank';tg.append(a)})}
const credentials = findText('a','Сменить пароль');
if (u.is_guest) {
    txt(credentials, 'Зарегистрироваться и сохранить сборки');
    credentials.href = link('LoginDesk', {upgrade: 1});
} else {
    act(credentials,()=>fieldDialog('Сменить пароль',[['current_password','Текущий пароль','','password'],['new_password','Новый пароль','','password']],async d=>{await api('me/password','POST',d);message('Пароль изменён')}));
}
act(findText('button','Выйти'),async()=>{await api('auth/logout','POST');location.replace('/')});
act(findText('button','Сохранить изменения'),async()=>{let v=Number(amount.value.replace(/\s/g,'')),pct=+below.value;if(!Number.isInteger(v)||v<1||(unit.selectedIndex===1&&v>100)||!Number.isFinite(pct)||pct<0||pct>100)throw Error('Проверьте пороги');await api('me','PATCH',{avito_pages_per_search:+pages.value,quiet_hours:checks[1].checked?{from:'23:00',to:'09:00'}:null});
for(const [kind,fields] of [['build_cheaper',{threshold_rub:unit.selectedIndex?null:v,threshold_pct:unit.selectedIndex?v:null}],['below_median',{threshold_pct:pct}],['incompatible_swap',{is_enabled:checks[0].checked}]]){let r=get(kind);await api('rules'+(r?'/'+r.id:''),r?'PATCH':'POST',{scope:'default',kind,...fields})}message('Настройки сохранены')});
const acct=$('section[aria-label=Аккаунт]');btn(acct,localStorage.getItem('theme')==='dark'?'Светлая тема':'Тёмная тема',()=>{localStorage.setItem('theme',localStorage.getItem('theme')==='dark'?'light':'dark');location.reload()});const ruleSection=$('section[aria-label="Правила уведомлений"]');for(const r of rules.filter(r=>r.scope!=='default')){let line=el('div','Правило №'+r.id+' · '+r.kind+' · '+rub(r.target_price));btn(line,'Удалить',async()=>{await api('rules/'+r.id,'DELETE');line.remove()});ruleSection.append(line)}nav()}
function canon(){const direct={ImportPhone:'Avito',ReportPhone:'Avito'};if(direct[page]){location.replace(link(direct[page]));return true}
if(mobile&&phoneMap[page]&&!rawPage.endsWith('Dark')){location.replace(link(phoneMap[page]));return true}return false}
(async()=>{if(canon())return;
if (page === 'Main' && params.has('design')) {
    document.documentElement.dataset.theme = rawPage.endsWith('Dark') ? 'dark' : 'light';
    document.body.classList.add('ready');
    return;
}
try{if(page.startsWith('Login')){
    const response = await fetch('/api/me');
    const current = response.ok ? await response.json() : null;
    const upgrade = current?.is_guest && params.has('upgrade');
    if (current && !upgrade) { location.replace(link('Builds', {upgrade:null})); return; }
    login(!!upgrade);
}
else{state.me=await api('me');const routes={DetailPhone:mobileDetail,SearchesPhone:mobileSearch,SettingsPhone:mobileSettings,Builds:builds,BuildsPhone:builds,Editor:editor,EditorPhone:editor,PickDesk:picker,PickPhone:picker,Model:product,Ads:ads,SearchesDesk:savedSearches,Avito:importView,BuildHistory:historyView,HistoryPhone:historyView,SettingsDesk:settings,NotifDesk:notifyView,NotifPhone:notifyView,SummaryPhone:summaryView,Main:()=>go('Builds')};if(!routes[page])throw Error('Экран не найден');await routes[page]()}
}catch(e){console.error(e);let h=el('div');h.className='empty';h.append(el('p',e.message));btn(h,'Мои сборки',()=>go('Builds',{build:null,model:null}));$('x-dc').replaceChildren(h)}finally{document.body.classList.add('ready')}})();
