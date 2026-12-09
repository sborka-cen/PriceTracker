const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const base = process.env.PRICE_TEST_URL || 'http://127.0.0.1:8790';
const output = path.join(__dirname, '..', 'Проверка интерфейса', 'andrew');
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const executablePath = process.env.PRICE_TEST_BROWSER || (fs.existsSync(chrome) ? chrome : undefined);

async function scenario(browser, width) {
    const context = await browser.newContext({ baseURL: base, viewport: { width, height: width === 390 ? 844 : 960 } });
    try {
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        const ready = () => page.locator('body.ready').waitFor();
        const pathIs = name => page.waitForURL(url => url.pathname.includes(name));
        const create = 'Игровая сборка AM5';
        async function capture(screen) {
            await page.evaluate(() => document.fonts.ready);
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), screen + ' overflows');
            await page.screenshot({path: path.join(output, screen + '-' + width + '.png')});
        }
        const registration = await context.request.post('/api/auth/register', {data: {
            email: 'screens-' + width + '-' + Date.now() + '@example.invalid',
            password: 'Local-preview-only', accept_terms: true,
        }});
        assert.equal(registration.status(), 201);
        await page.goto('/Builds.dc.html');
        await page.getByText('Создайте первую сборку').waitFor();
        await page.getByRole('button', {name:'Создать сборку'}).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByLabel('Название').fill(create);
        await dialog.getByLabel('Заметка').fill('Для игр и монтажа видео');
        await dialog.getByLabel('Бюджет, ₽').fill('95000');
        await dialog.locator('[type=submit]').click();
        await pathIs('Editor');
        await ready();
        const build = new URL(page.url()).searchParams.get('build');
        for (const [part, slot, term] of [['Процессор','cpu','7800X3D'], ['Материнская плата','motherboard','B650 Tomahawk']]) {
            await page.locator('[data-key]').filter({hasText:part}).first().getByRole('button', {name:'Выбрать',exact:true}).click();
            await pathIs('Pick');
            await ready();
            const search = page.getByRole('searchbox');
            const compatible = page.getByRole('button', {name:'Подходят к сборке'});
            const rows = page.locator('tbody tr');
            assert.equal(await compatible.getAttribute('aria-pressed'), 'true');
            if (slot === 'motherboard') {
                assert.equal(await rows.filter({hasText:'MSI PRO H610M-E DDR4'}).count(), 0);
                await compatible.click();
                const mismatch = rows.filter({hasText:'MSI PRO H610M-E DDR4'});
                assert.ok(await mismatch.getByRole('button').isDisabled());
                assert.match(await mismatch.innerText(), /сокет/i);
                await compatible.click();
                await capture('s05');
                await search.fill('несуществующая модель');
                await page.getByRole('button', {name:'Сбросить поиск и фильтры'}).click();
                assert.equal(await search.inputValue(), '');
            }
            await search.fill(term);
            const row = rows.first();
            const detail = new URL(await row.getByRole('link').getAttribute('href'), base);
            assert.equal(detail.searchParams.get('slot'), slot);
            assert.equal(detail.searchParams.get('build'), build);
            const model = detail.searchParams.get('model');
            assert.ok(model);
            await row.getByRole('link').click();
            await page.waitForURL(url => /Model|DetailPhone/.test(url.pathname));
            await ready();
            await page.goBack();
            await ready();
            await search.fill(term);
            await rows.first().getByRole('button', {name:'Выбрать'}).click();
            await pathIs('Editor');
            await ready();
            const returned = new URL(page.url()).searchParams;
            for (const [key, value] of Object.entries({build, slot, model})) assert.equal(returned.get(key), value);
        }
        await page.reload();
        await ready();
        assert.match(await page.locator('body').innerText(), /60\s?480/);
        if (width === 390) {
            await page.getByRole('link', {name:'Итог',exact:true}).click();
            await pathIs('SummaryPhone');
            await ready();
            assert.match(await page.locator('body').innerText(), /60\s?480/);
            await context.grantPermissions(['clipboard-read', 'clipboard-write'], {origin:base});
            await page.getByRole('button', {name:'Скопировать смету'}).click();
            assert.match(await page.evaluate(() => navigator.clipboard.readText()), /60480/);
            await page.getByRole('link', {name:'Детали',exact:true}).click();
            await ready();
            const boardSource = page.locator('[data-key]').filter({hasText:'MSI MAG B650 Tomahawk WiFi'}).getByLabel('Источник цены');
            await Promise.all([page.waitForNavigation(), boardSource.selectOption('used')]);
            await ready();
            await page.getByRole('link', {name:'Итог',exact:true}).click();
            await ready();
            assert.equal(await page.locator('[data-summary=best]').innerText(), 'нет цены');
            assert.equal(await page.locator('[data-summary=used]').innerText(), 'нет цены');
            await page.getByRole('link', {name:'Детали',exact:true}).click();
            await ready();
            await Promise.all([page.waitForNavigation(), boardSource.selectOption('auto')]);
            await ready();
        }
        const second = await context.request.post('/api/builds', {data: {
            name: 'Рабочая станция для обработки фотографий и монтажа', note: 'Компактный корпус, бюджет до 70 000 ₽',
        }});
        assert.equal(second.status(), 201);
        const officeId = (await second.json()).id;
        const cpus = await context.request.get('/api/models?slot=cpu&q=7600');
        const cpu = (await cpus.json()).items.find(item => item.name === 'AMD Ryzen 5 7600');
        const saved = await context.request.put('/api/builds/' + officeId + '/slots/cpu', {data:{model_id:cpu.id}});
        assert.ok(saved.ok());
        await page.goto('/Builds.dc.html');
        const card = page.locator('article').filter({has:page.getByRole('link',{name:create,exact:true})});
        await card.getByRole('link').waitFor();
        await capture('s03');
        await card.getByRole('button', {name:/Дублировать/}).click();
        await dialog.locator('[type=submit]').click();
        await pathIs('Editor');
        await ready();
        assert.notEqual(new URL(page.url()).searchParams.get('build'), build);
        assert.match(await page.locator('body').innerText(), /60\s?480/);

        await page.evaluate(() => localStorage.setItem('theme', 'dark'));
        await page.goto('/Builds.dc.html');
        await card.getByRole('link').waitFor();
        assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
        await page.goto('/PickDesk.dc.html?build=' + build + '&slot=motherboard');
        await ready();
        assert.equal(await page.getByRole('button', {name:'В сборке'}).count(), 1);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.deepEqual(errors, []);
        console.log('PASS', width, 'px: create, compatibility, empty search, detail, select, persistence, duplicate, dark theme');
    } finally { await context.close(); }
}

(async () => {
    fs.mkdirSync(output, {recursive:true});
    const browser = await chromium.launch({executablePath, headless:true});
    try {
        for (const width of [1440,768,390]) await scenario(browser, width);
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
