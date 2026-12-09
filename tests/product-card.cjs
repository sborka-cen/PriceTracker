const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');

async function run() {
    const baseURL = process.env.PRICE_TEST_URL || 'http://127.0.0.1:8790';
    const browser = await chromium.launch({executablePath: process.env.PRICE_TEST_BROWSER});
    const output = path.join(__dirname, '..', 'docs', 'screenshots', 'product-card');
    fs.mkdirSync(output, {recursive: true});
    try {
        const context = await browser.newContext({baseURL, viewport: {width: 1440, height: 980}});
        const page = await context.newPage();
        const api = context.request;
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        const ready = () => page.locator('body.ready').waitFor();
        async function open(url) {
            await page.goto(url);
            await ready();
        }
        async function source(row, value) {
            const button = row.locator('[data-source=' + value + ']');
            await Promise.all([
                page.waitForResponse(r => r.url().endsWith('/slots/motherboard') && r.request().method() === 'PUT' && r.ok()),
                page.waitForNavigation(),
                button.click()
            ]);
            await ready();
            assert.equal(await button.getAttribute('aria-pressed'), 'true');
        }
        async function dimensions(card, width) {
            const frame = await card.locator('.part-photo').boundingBox();
            const size = width === 390 ? 72 : 112;
            assert.deepEqual([frame.width, frame.height], [size, size]);
            const actions = await card.locator('.part-actions > *').evaluateAll(nodes =>
                nodes.map(node => ({w: node.offsetWidth, h: node.offsetHeight})));
            assert.ok(actions.every(a => Math.abs(a.w - actions[0].w) <= 1 && a.h >= 44));
            if (width === 1440) assert.equal(actions[0].w, 160);
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        }

        assert.ok((await api.post('/api/auth/register', {data: {
            email: 'card-' + Date.now() + '@test.invalid', password: 'Product-card-2026', accept_terms: true
        }})).ok());
        const build = await (await api.post('/api/builds', {data: {name: 'Сборка AM5'}})).json();
        const boards = (await (await api.get('/api/models?slot=motherboard&limit=500')).json()).items;
        const board = boards.find(m => m.name === 'MSI MAG B650 Tomahawk WiFi');
        const editor = '/Editor.dc.html?build=' + build.id;
        const detail = '/Model.dc.html?build=' + build.id + '&slot=motherboard&model=' + board.id;
        const row = page.locator('[data-slot=motherboard]');
        const card = page.locator('[data-detail]');

        await open('/Model.dc.html?model=' + board.id);
        await page.getByRole('button', {name: 'Выбрать сборку'}).click();
        await page.getByRole('dialog').getByRole('link', {name: build.name}).click();
        await page.getByRole('button', {name: 'Добавить в сборку'}).click();
        await page.waitForURL(/Editor/);
        await ready();
        await source(row, 'used');
        await page.reload();
        await ready();
        assert.equal(await row.locator('[data-source=used]').getAttribute('aria-pressed'), 'true');
        const usedPrice = board.used.median == null ? 'Нет цены' :
            board.used.median.toLocaleString('ru-RU') + '\u00a0₽';
        assert.equal(await row.locator('[data-price=used] strong').textContent(), usedPrice);
        const saved = await (await api.get('/api/builds/' + build.id)).json();
        assert.equal(saved.total_best, board.used.median);
        assert.equal(saved.slots.find(s => s.slot === 'motherboard').source, 'used');
        await source(row, 'new');
        assert.equal((await (await api.get('/api/builds/' + build.id)).json()).total_best, board.price_from);
        await source(row, 'auto');

        for (const width of [1440, 768, 390]) {
            await page.setViewportSize({width, height: width === 390 ? 844 : 980});
            for (const theme of ['light', 'dark']) {
                await page.evaluate(t => localStorage.setItem('theme', t), theme);
                await open(editor);
                await dimensions(row, width);
                await row.locator('img').waitFor();
                await page.evaluate(() => document.fonts.ready);
                if (width !== 768) {
                    if (width === 390) await row.evaluate(el => el.scrollIntoView({block: 'center'}));
                    await page.screenshot({path: path.join(output, 'S04-' + width + '-' + theme + '.png')});
                }
                await row.getByRole('link', {name: board.name}).click();
                await ready();
                await dimensions(card, width);
                const img = card.locator('img');
                await img.waitFor();
                assert.ok(await img.evaluate(n => n.complete && n.naturalWidth > 0));
                assert.equal(await img.getAttribute('src'), '/assets/photos/' + require('../web/photos/index.json')[board.name].file);
                if (width !== 768) {
                    await page.screenshot({path: path.join(output, 'S06-' + width + '-' + theme + '.png')});
                }
                await page.getByRole('link', {name: 'Объявления', exact: true}).click();
                await page.waitForURL(/Ads/);
                const params = new URL(page.url()).searchParams;
                assert.deepEqual(['build','slot','model'].map(k => params.get(k)), [String(build.id),'motherboard',String(board.id)]);
                await page.goBack();
                await page.getByRole('button', {name: 'Вернуться к сборке', exact: true}).click();
                await page.waitForURL(/Editor/);
                await ready();
            }
        }

        await open(editor);
        await source(row, 'used');
        await source(row, 'auto');
        await page.route('**/assets/photos/*.webp', route => route.abort());
        await Promise.all([
            page.waitForEvent('requestfailed', request => request.url().endsWith('.webp')),
            open(detail)
        ]);
        await page.getByText('Нет фото', {exact: true}).waitFor();
        await dimensions(card, 390);
        await page.unroute('**/assets/photos/*.webp');
        const cpus = (await (await api.get('/api/models?slot=cpu&limit=500')).json()).items;
        const incompatible = cpus.find(m => m.name === 'Intel Core i5-12400F');
        await open('/Model.dc.html?build=' + build.id + '&model=' + incompatible.id);
        await page.getByRole('button', {name: 'Добавить в сборку'}).click();
        await page.locator('.toast').filter({hasText: /сокет/i}).waitFor();
        assert.equal((await (await api.get('/api/builds/' + build.id)).json()).filled_slots, 1);
        const withoutPhoto = cpus.filter(m => !require('../web/photos/index.json')[m.name])
            .sort((a, b) => b.name.length - a.name.length)[0];
        await open('/Model.dc.html?model=' + withoutPhoto.id);
        assert.equal(await page.locator('h1').innerText(), withoutPhoto.name);
        await page.getByText('Нет фото', {exact: true}).waitFor();
        await dimensions(card, 390);

        await open(editor);
        await row.getByRole('link', {name: 'Заменить'}).click();
        await page.waitForURL(/PickPhone/);
        assert.equal(new URL(page.url()).searchParams.get('slot'), 'motherboard');
        const replacement = boards.find(m => m.name === 'ASRock B650M-HDV/M.2');
        await page.getByRole('searchbox').fill(replacement.name);
        await page.locator('[data-key="' + replacement.id + '"] button').click();
        await page.waitForURL(/EditorPhone/);
        await row.getByRole('link', {name: replacement.name}).waitFor();
        await row.getByRole('button', {name: 'Убрать'}).click();
        await page.locator('dialog button[type=submit]').click();
        await row.getByRole('link', {name: 'Выбрать'}).waitFor();
        assert.deepEqual(errors, []);
        console.log('PASS sources, persistence, totals, add, navigation, removal, photos, themes and responsive layout');
    } finally {
        await browser.close();
    }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
