// ==UserScript==
// @name         Сборка Цен: скопировать объявления Авито
// @namespace    sborka-cen
// @version      0.1.0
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

  function copy() {
    const ads = collect();
    if (!ads.length) {
      toast('Объявлений на странице не нашёл. Это страница выдачи?');
      return;
    }
    const payload = JSON.stringify({ source: 'avito', page: location.href, copiedAt: new Date().toISOString(), ads }, null, 2);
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
