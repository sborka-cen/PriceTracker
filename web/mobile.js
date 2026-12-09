async function mobileDetail() {
    const model = await detailHeader();
    const offers = $('[data-offers]');
    const proto = offers.firstElementChild.cloneNode(true);
    offers.replaceChildren();
    for (const offer of model.offers) {
        const row = proto.cloneNode(true);
        const shop = $('a', row);
        txt(shop, offer.shop);
        shop.href = offer.url;
        const stock = offer.in_stock === true ? 'В наличии' : offer.in_stock === false ? 'Нет в наличии' : 'Наличие уточняется';
        txt(shop.nextElementSibling, [stock, offer.origin, date(offer.updated_at)].join(' · '));
        txt(row.lastElementChild, rub(offer.price));
        offers.append(row);
    }
    if (!model.offers.length) empty(offers, 'Нет предложений магазинов');
    modelHistory($('svg[role=img]').parentElement, await api('models/' + mid + '/history?days=30'));
    nav();
}
async function mobileSearch(){const list=await api('builds/'+bid+'/slots/'+slot+'/searches'),b=await api('builds/'+bid);bind($('x-dc'),{isList:true,searches:list.map(r=>({...r,name:r.label,fresh:date(r.last_synced_at),ads:'Открыть объявления'}))});repl('Игровая 2026, видеокарта',b.name+' · '+names[slot]);for(const n of $$('[data-key]')){const r=list.find(x=>x.id===+n.dataset.key);$('a',n).href=link('Ads',{search:r.search_id});act($('button',n),()=>fieldDialog('Изменить поиск',[['label','Название',r.label],['remove','Удалить поиск',false,'checkbox']],async d=>{await api('slot-searches/'+r.id,d.remove?'DELETE':'PATCH',d.remove?undefined:{label:d.label});location.reload()}))}
const inp=$('#new-search');txt(inp.nextElementSibling,'Свободных поисков: '+(5-list.length));btn(inp.parentElement,'Сохранить поиск',async()=>{await api('builds/'+bid+'/slots/'+slot+'/searches','POST',{url:inp.value,label:new URL(inp.value).searchParams.get('q')||names[slot]});location.reload()});act(findText('button','Обновить с Авито'),()=>go('Avito'));act(findText('button','Вставить из скрипта'),()=>go('Avito',{paste:1}));nav()}
async function mobileSettings(){for(const [a,b] of [['s-pages','sd-pages'],['s-drop','sd-drop'],['s-below','sd-below']])$('#'+a).id=b;
const section=$('section[aria-label="Аккаунт"]');btn(section,'Сохранить изменения',()=>{});let t=$('#sd-pages');t.previousElementSibling.setAttribute('aria-label','Меньше страниц');t.nextElementSibling.setAttribute('aria-label','Больше страниц');await settings()}
