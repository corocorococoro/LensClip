import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Old, local-only records without achievement data. Include an earlier issue,
// a full month, and a saved failure. No network access to a real provider.
async function seed(page: Page) {
    await page.route('https://tile.openstreetmap.org/**', (route) =>
        route.fulfill({ contentType: 'image/png', body: readFileSync('device/public/icon-192.png') }),
    );
    await page.goto('/');
    await expect(page.getByRole('heading', { name: '図鑑' })).toBeVisible();
    await page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve) => {
            const request = indexedDB.open('LensClip');
            request.onsuccess = () => resolve(request.result);
        });
        const bytes = await (await fetch('/icon-192.png')).arrayBuffer();
        const tx = db.transaction(['photos', 'images', 'thumbs'], 'readwrite');
        for (let i = 0; i < 13; i++) {
            const id = crypto.randomUUID();
            const created = new Date();
            if (!i) created.setFullYear(created.getFullYear() - 1);
            else created.setDate(1);
            created.setHours(10, 0, i, 0);
            tx.objectStore('photos').add({
                id,
                title: '花' + i,
                created: +created,
                category: 'plant',
                tags: ['春'],
                gps: i === 4 ? { latitude: 35, longitude: 139 } : null,
                result: null,
                phase: i === 12 ? 'failed' : 'saved',
                due: 0,
                attempts: 0,
            });
            for (const store of ['images', 'thumbs']) tx.objectStore(store).add({ id, bytes });
        }
        await new Promise<void>((resolve) => (tx.oncomplete = () => resolve()));
        db.close();
    });
    await page.reload();
    await expect(page.getByText('1年前の今ごろ')).toBeVisible();
}

test('the issue follows the calendar, keeps a printed summary, and returns to its own month', async ({
    page,
}) => {
    await seed(page);
    await page.locator('a[href="#/magazine"]').click();
    await expect(page.getByText('はっけん 11 けん')).toBeVisible();
    const pages = page.locator('main a[href^="#/photo/"]');
    await expect(pages).toHaveCount(11);
    await expect(pages.first()).toContainText('花1');
    await expect(pages.last()).toContainText('花11');
    await expect(page.getByText(/こんげつの1まい/)).toContainText('花9');
    await expect(page.getByText('こんげつの まとめ')).toBeVisible();
    await expect(page.getByText('12けんの はっけん')).toBeVisible();
    await page.evaluate(() => {
        window.print = () => (document.body.dataset.printed = 'yes');
    });
    await expect(page.locator('main img')).toHaveCount(12);
    await page.getByText('印刷・PDF保存').click();
    await expect(page.locator('body')).toHaveAttribute('data-printed', 'yes');
    await page.getByText('号の一覧へ').click();
    await page.getByText('1件の発見', { exact: true }).click();
    await pages.first().click();
    await page.getByText('月刊図鑑へ戻る').click();
    await expect(pages).toHaveCount(1);
    await expect(pages.first()).toContainText('花0');
});

test('five distinct answers per round and a new first card on restart', async ({ page }) => {
    await seed(page);
    await page.getByText('発見クイズ').click();
    const names = new Set<string>();
    for (let i = 1; i <= 5; i++) {
        await expect(page.getByText(i + ' / 5')).toBeVisible();
        const next = page.getByText(i === 5 ? 'クイズを終える' : '次の写真へ');
        await expect(next).toHaveCount(0);
        await page.getByText('タップして答えを見る').click();
        names.add(await page.locator('main p.text-2xl').innerText());
        await next.click();
    }
    expect(names.size).toBe(5);
    await page.getByText('もう一度遊ぶ').click();
    await page.getByText('タップして答えを見る').click();
    expect(await page.locator('main p.text-2xl').innerText()).not.toBe([...names][0]);
});

test('photo pins, category picker, scroll recovery and fixed milestones survive deletion', async ({
    page,
}) => {
    await seed(page);
    await page.getByText('図鑑を見る').click();
    const card = page.locator('main a[href^="#/photo/"]').filter({ hasText: /花0$/ });
    await card.scrollIntoViewIfNeeded();
    const y = await page.evaluate(() => scrollY);
    expect(y).toBeGreaterThan(0);
    await card.click();
    await page.getByText('図鑑へ戻る').click();
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(y - 60);
    await card.click();
    await page.getByLabel('写真のメニュー').click();
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByText('図鑑から削除').click();
    await expect(page.locator('main a').filter({ hasText: '10件目' })).toContainText('花9');
    await page.getByRole('button', { name: '地図' }).click();
    const pin = page.locator('.photo-pin img');
    await expect(pin).toHaveAttribute('src', /^blob:/);
    await pin.click();
    await page.locator('.leaflet-popup a[href^="#/photo/"]').click();
    await page.getByRole('button', { name: 'しょくぶつ' }).click();
    await page.getByRole('dialog').getByText('むし').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'むし' })).toBeVisible();
    await page.getByText('図鑑へ戻る').click();
    await expect(pin).toBeVisible();
});

test('location fallback needs the dedicated capture action; gallery imports never ask', async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'maxTouchPoints', { value: 5 });
        if (!('capture' in HTMLInputElement.prototype))
            Object.defineProperty(HTMLInputElement.prototype, 'capture', { value: '' });
        (window as any).locations = 0;
        Object.defineProperty(navigator, 'geolocation', {
            value: {
                getCurrentPosition(ok: PositionCallback) {
                    (window as any).locations++;
                    ok({ coords: { latitude: 35, longitude: 139 } } as GeolocationPosition);
                },
            },
        });
    });
    await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
    await page.goto('/#/settings');
    await page.getByText('撮影場所を保存', { exact: true }).click();
    await expect(page.getByRole('switch')).toBeChecked();
    await page.getByRole('link', { name: 'ホーム', exact: true }).click();
    const picker = page.waitForEvent('filechooser');
    await page.getByText('現在地を付けて撮る').click();
    await (await picker).setFiles('device/public/icon-192.png');
    await expect(page.getByText('みつけたばしょ')).toBeVisible();
    const gallery = page.waitForEvent('filechooser');
    await page.locator('nav button').click();
    await expect(page.locator('input[type=file]')).not.toHaveAttribute('capture');
    await (await gallery).setFiles('device/public/icon-192.png');
    await expect(page.getByText('みつけたばしょ')).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).locations)).toBe(1);
});

test('failed local saves identify the affected file, can retry and do not duplicate successes', async ({
    page,
}) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: '図鑑' })).toBeVisible();
    const good = {
        name: 'one.png',
        mimeType: 'image/png',
        buffer: readFileSync('device/public/icon-192.png'),
    };
    await page
        .locator('input[accept="image/*"]')
        .setInputFiles([good, { ...good, name: 'two.png', buffer: Buffer.from('invalid') }]);
    await expect(page.getByRole('alert')).toContainText('two.png');
    await expect(page.locator('main a[href^="#/photo/"]')).toHaveCount(1);
    await page.getByText('もう一度保存').click();
    await expect(page.getByRole('alert')).toContainText('two.png');
    await expect(page.locator('main a[href^="#/photo/"]')).toHaveCount(1);
    await page.getByText('閉じる').click();
    await expect(page.getByRole('alert')).toHaveCount(0);
});
