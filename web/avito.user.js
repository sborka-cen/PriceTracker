// ==UserScript==
// @name         Сборка Цен: скопировать объявления Авито
// @namespace    sborka-cen
// @version      0.2.1
// @description  Кнопка на странице выдачи Авито: копирует в буфер объявления, которые уже видны на странице (ссылка, заголовок, цена). Ничего не запрашивает у Авито сам.
// @match        https://www.avito.ru/*
// @match        https://m.avito.ru/*
// @grant        GM_setClipboard
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  // Только чтение DOM открытой страницы: без fetch, без перехода по страницам.

  function text(el) {
    return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
  }

  function parsePrice(card) {
    const meta = card.querySelector('meta[itemprop="price"]');
    if (meta && meta.content) return Number(meta.content) || null;
    const raw = text(card.querySelector('[data-marker="item-price-value"], [data-marker="item-price"]'));
    const digits = raw.replace(/[^\d]/g, '');
    return digits ? Number(digits) : null;
  }

  function collect() {
    // Выдача: data-marker="item"; рекомендации на главной: карточки schema.org/Product
    const cards = document.querySelectorAll('[data-marker="item"], [itemtype*="schema.org/Product"]');
    const seen = new Set();
    const ads = [];
    cards.forEach((card) => {
      const link = card.querySelector('a[data-marker="item-title"]') || card.querySelector('a[itemprop="url"]');
      if (!link) return;
      const url = new URL(link.getAttribute('href'), location.origin);
      url.search = '';
      const id = card.getAttribute('data-item-id') || (url.pathname.match(/_(\d+)$/) || [])[1] || '';
      if (seen.has(url.href)) return;
      seen.add(url.href);
      ads.push({
        id,
        url: url.href,
        title: text(link) || (link.getAttribute('title') || '').replace(/^Объявление «(.*)»$/, '$1'),
        price: parsePrice(card),
        snippet: text(card.querySelector('[data-marker="item-description"]')),
        condition: /б.у|бывш.+употреблении/i.test(text(card)) ? 'used' : /новый товар/i.test(text(card)) ? 'new' : 'unknown',
        is_shop: /компания|магазин/i.test(text(card.querySelector('[data-marker*="seller"]'))) ? true : /частное лицо/i.test(text(card)) ? false : null,
        place: text(card.querySelector('[data-marker="item-address"], [data-marker="item-location"]')),
      });
    });
    return ads;
  }

  function toast(msg) {
    const t = document.createElement('div');
    t.textContent = msg;
    Object.assign(t.style, {
      position: 'fixed', right: '16px', bottom: '72px', zIndex: 99999,
      background: '#111', color: '#fff', padding: '10px 14px', borderRadius: '8px',
      font: '14px/1.4 system-ui, sans-serif', maxWidth: '320px',
    });
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3500);
  }

// The return channel is limited to the local application.
(function(){
 const key='sborka-run',hash=new URLSearchParams(location.hash.slice(1));let job;
 try{if(hash.has('sborka')){let callback=new URL(hash.get('callback'));if(!['127.0.0.1','localhost'].includes(callback.hostname)||!['http:','https:'].includes(callback.protocol)||!window.opener)return;
 job={nonce:hash.get('sborka'),origin:callback.origin,limit:Math.min(10,Math.max(1,+hash.get('pages')||1)),url:location.href.split('#')[0],pages:[],ads:{}};sessionStorage.setItem(key,JSON.stringify(job));history.replaceState(null,'',job.url)}
 else job=JSON.parse(sessionStorage.getItem(key)||'null')}catch{return}
 if(!job||!window.opener)return;
 function finish(reason){sessionStorage.removeItem(key);window.opener.postMessage({type:'sborka-result',nonce:job.nonce,packet:{source:'sborka-cen-userscript',version:'0.2.1',searchUrl:job.url,city:new URL(job.url).pathname.startsWith('/moskva/')?'moskva':null,pages:job.pages,stoppedBecause:reason,ads:Object.values(job.ads)}},job.origin)}
 function read(){if(document.querySelector('[data-marker*="captcha"],iframe[src*="captcha"]')||/доступ ограничен|подтвердите, что вы не робот/i.test(document.title)){finish('captcha');return}
 let cards=collect();if(!cards.length){finish('no_more_pages');return}for(let a of cards)job.ads[a.id]=a;
 const pg=Number(new URL(location.href).searchParams.get('p'))||1;job.pages.push(pg);
 if(job.pages.length>=job.limit){finish('pages_limit');return}
 const next=document.querySelector('[data-marker="pagination-button/nextPage"],a[rel="next"]');if(!next?.href||new URL(next.href).origin!==location.origin){finish('no_more_pages');return}
 sessionStorage.setItem(key,JSON.stringify(job));location.assign(next.href)}
 setTimeout(read,1800)
})();
  function copy() {
    const ads = collect();
    if (!ads.length) {
      toast('Объявлений на странице не нашёл. Это страница выдачи?');
      return;
    }
    const payload = JSON.stringify({ source: 'sborka-cen-userscript', version: '0.2.1', searchUrl: location.href, city: location.pathname.startsWith('/moskva/') ? 'moskva' : null, pages: [Number(new URL(location.href).searchParams.get('p')) || 1], copiedAt: new Date().toISOString(), ads }, null, 2);
    GM_setClipboard(payload, 'text');
    const noPrice = ads.filter((a) => a.price == null).length;
    toast(`Скопировано объявлений: ${ads.length}` + (noPrice ? ` (без цены: ${noPrice})` : '') + '. Вставьте на сайте «Сборка Цен».');
  }

  const btn = document.createElement('button');
  btn.textContent = 'Скопировать объявления';
  btn.title = 'Сборка Цен: скопировать видимые на странице объявления в буфер';
  Object.assign(btn.style, {
    position: 'fixed', right: '16px', bottom: '16px', zIndex: 99999,
    padding: '10px 14px', border: 'none', borderRadius: '8px', cursor: 'pointer',
    background: '#0a7cff', color: '#fff', font: '600 14px/1 system-ui, sans-serif',
    boxShadow: '0 2px 8px rgba(0,0,0,.25)',
  });
  btn.addEventListener('click', copy);
  document.body.appendChild(btn);
})();
