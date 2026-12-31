import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tiff, wrap } from '../../tests/frontend/fixtures/imageMetadata.mjs';

const answer = {
    box_2d: [200, 100, 800, 700],
    name: 'ひまわり',
    description: '黄色の花です。',
    category: 'plant',
    english: 'sunflower',
    facts: ['夏に咲きます'],
    questions: ['どんな色？'],
    tags: ['なつ'],
};
const photo = {
    name: 'private.png',
    mimeType: 'image/png',
    buffer: readFileSync('device/public/icon-192.png'),
};
const settings = (page: Page) => page.locator('header').getByRole('link', { name: '設定' }).click();
const camera = (page: Page) => page.getByRole('button', { name: '写真を撮る・選ぶ' }).first();
const menu = (page: Page) => page.getByLabel('写真のメニュー').click();
const chooseRegion = async (page: Page) => {
    await menu(page);
    await page.getByRole('button', { name: '範囲を選んで調べる' }).click();
};
const frameToggle = (page: Page) => page.getByRole('button', { name: '認識した範囲を表示' });
const edit = async (page: Page) => {
    await menu(page);
    await page.getByRole('button', { name: '記録を編集' }).click();
};
const upload = async (page: Page, consent = false, file = photo) => {
    const picker = page.waitForEvent('filechooser');
    await camera(page).click();
    if (consent) await page.getByRole('button', { name: '同意して写真を選ぶ' }).click();
    await (await picker).setFiles(file);
};
// Playwright route interception is inconsistent with an active WebKit service worker.
// Stub only the AI transport, leaving the real app, IndexedDB and shell caching enabled.
async function enable(page: Page, reply: () => Promise<{ status: number; data: unknown }>, base = '') {
    await page.context().exposeFunction('analysisStub', reply);
    await page.context().addInitScript(() => {
        const original = window.fetch.bind(window);
        window.fetch = async (input, init) => {
            if (input === '/api/status')
                return Response.json({
                    enabled: new Headers(init?.headers).get('X-LensClip-Consent') === '2',
                });
            if (input !== '/api/analyze') return original(input, init);
            if (new Headers(init?.headers).get('X-LensClip-Correction') === '1') {
                const bytes = new Uint8Array(await (init?.body as Blob).arrayBuffer());
                if (new DataView(bytes.buffer).getUint16(1 + bytes[0]) !== 0xffd8)
                    throw new Error('Missing image');
                (window as any).correction = new TextDecoder().decode(bytes.slice(1, 1 + bytes[0]));
                const { status, data } = await (window as any).analysisStub();
                return Response.json(data, { status });
            }
            if (
                init?.method !== 'POST' ||
                new Headers(init.headers).get('X-LensClip-Consent') !== '2' ||
                new Headers(init.headers).get('X-LensClip-Cards') !== '2' ||
                new Headers(init.headers).get('Content-Type') !== 'image/jpeg' ||
                !(init.body instanceof ArrayBuffer) ||
                new DataView(init.body).getUint16(0) !== 0xffd8
            ) {
                throw new Error('Unexpected AI request');
            }
            if ((window as any).outgoing) {
                const bmp = await createImageBitmap(new Blob([init.body], { type: 'image/jpeg' }));
                (window as any).outgoing.push([
                    bmp.width,
                    bmp.height,
                    new Headers(init.headers).get('X-LensClip-Focus'),
                ]);
                bmp.close();
            }
            const { status, data } = await (window as any).analysisStub();
            return Response.json(data, { status });
        };
    });
    await page.goto(base + '/');
    await expect(camera(page)).toBeVisible();
}

test('opens without login, saves, edits, finds, quizzes and restores without duplicates', async ({
    page,
}, info) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: '図鑑', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await page.screenshot({ path: info.outputPath('home.png') });
    await upload(page);
    await edit(page);
    await page.getByLabel('名前', { exact: true }).fill('すみれ');
    await page.getByLabel('カテゴリ').selectOption('plant');
    await page.getByLabel(/タグ/).fill('はる 散歩');
    await page.getByRole('button', { name: '保存する' }).click();
    await expect(page.getByRole('heading', { name: 'すみれ' })).toBeVisible();
    await page.reload();
    await expect(page.locator('main img')).toBeVisible();
    await page.getByText('図鑑へ戻る').click();
    await page.getByLabel('図鑑を検索').fill('はる');
    await page.getByRole('button', { name: 'カテゴリ' }).click();
    await expect(page.getByRole('heading', { name: 'しょくぶつ' })).toBeVisible();
    await page.goto('/#/quiz');
    await expect(page.getByText('これ、なんだっけ？')).toHaveCount(1);
    await page.getByRole('button', { name: /答えを見る/ }).click();
    await page.getByRole('button', { name: 'おぼえてた！' }).click();
    await expect(page.getByText('🌟おぼえてた！')).toBeVisible();
    await expect(page.getByText('すみれ', { exact: true })).toBeVisible();
    await page.goto('/#/magazine');
    await expect(page.getByText('すみれ', { exact: true })).toBeVisible();
    await settings(page);
    await page.getByRole('link', { name: 'バックアップと機種変更' }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: '写真と記録をファイルに保存' }).click();
    const path = await (await download).path();
    await expect(page.getByText(/保存先に「LensClip-/)).toBeVisible();
    await settings(page);
    await page.getByText('この図鑑を削除').click();
    await expect(page.getByText(/写真1枚と記録、設定/)).toBeVisible();
    await page.getByRole('button', { name: 'キャンセル' }).click();
    await page.getByText('この図鑑を削除').click();
    await page.getByRole('button', { name: '削除する' }).click();
    await expect(page.getByText('このブラウザの図鑑と設定を削除しました。')).toBeVisible();
    await page.getByRole('link', { name: 'バックアップと機種変更' }).click();
    await expect(page.getByText('写真と記録をファイルに保存', { exact: true })).toHaveCount(0);
    const zip = page.locator('input[accept=".zip"]');
    await zip.setInputFiles(path);
    await expect(page.getByText('写真と記録を1件追加しました。')).toBeVisible();
    await page.goto('/#/library');
    await page.getByText('すみれ').click();
    await edit(page);
    await page.getByLabel('名前', { exact: true }).fill('スミレ');
    await page.getByRole('button', { name: '保存する' }).click();
    await expect(page.getByRole('heading', { name: 'スミレ' })).toBeVisible();
    await page.goto('/#/settings/backup');
    await zip.setInputFiles(path);
    await expect(page.getByText('追加する記録はありませんでした。')).toBeVisible();
    await page.goto('/#/library');
    await expect(page.getByText('スミレ')).toHaveCount(1);
    await expect(page.locator('main img')).toBeVisible();
});

test('home screen icons are cached at the sizes declared for iOS and Android', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    const icons = await page.evaluate(async () => {
        const apple = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')!;
        const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!;
        const { icons } = await (await fetch(manifest.href)).json();
        const entries = [...icons, { src: apple.href, purpose: 'apple', sizes: apple.sizes.value }];
        return Promise.all(
            entries.map(async ({ src, sizes, purpose = 'any' }) => {
                const response = await caches.match(src);
                if (!response) throw new Error('Missing cached icon: ' + src);
                const image = await createImageBitmap(await response.blob());
                const actual = image.width + 'x' + image.height;
                image.close();
                return { purpose, sizes, actual };
            }),
        );
    });
    for (const icon of icons) expect(icon.actual).toBe(icon.sizes);
    expect(icons.map(({ purpose, sizes }) => purpose + ' ' + sizes)).toEqual(
        expect.arrayContaining(['apple 180x180', 'any 192x192', 'any 512x512', 'maskable 512x512']),
    );
});

test('offline shell persists a queued photo and reconnects once across two tabs', async ({
    page,
    context,
    browserName,
}) => {
    let calls = 0;
    // WebKit's Playwright offline switch blocks FileReader and SW navigation.
    // Cut off the origin itself: all requests fail until the second tab has loaded.
    let reachable = true;
    const origin = createServer(async (req, res) => {
        if (!reachable) {
            res.destroy();
            return;
        }
        const upstream = await fetch('http://127.0.0.1:8795' + req.url);
        res.writeHead(upstream.status, {
            'Content-Type': upstream.headers.get('Content-Type') ?? 'application/octet-stream',
        });
        res.end(Buffer.from(await upstream.arrayBuffer()));
    });
    origin.listen(0, '127.0.0.1');
    await once(origin, 'listening');
    try {
        const addr = origin.address();
        if (!addr || typeof addr === 'string') throw new Error('Missing origin');
        await context.addInitScript(() => {
            if (localStorage.getItem('simulatedOffline'))
                Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
        });
        await enable(
            page,
            async () => {
                calls++;
                return { status: 200, data: answer };
            },
            'http://127.0.0.1:' + addr.port,
        );
        await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
        await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
        reachable = false;
        await page.evaluate(() => {
            localStorage.setItem('simulatedOffline', '1');
            Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
            window.dispatchEvent(new Event('offline'));
        });
        if (browserName === 'chromium') await context.setOffline(true);
        await expect(page.getByText(/オフラインです/)).toBeVisible();
        await upload(page, true);
        await expect(page.getByText('分析待ち', { exact: true })).toBeVisible();
        await page.reload();
        await expect(page.getByText('分析待ち', { exact: true })).toBeVisible();
        expect(calls).toBe(0);
        const second = await context.newPage();
        await second.goto(page.url());
        await expect(second.getByText('分析待ち', { exact: true })).toBeVisible();
        reachable = true;
        await context.setOffline(false);
        for (const tab of [page, second])
            await tab.evaluate(() => {
                localStorage.removeItem('simulatedOffline');
                Reflect.deleteProperty(navigator, 'onLine');
                window.dispatchEvent(new Event('online'));
            });
        await second.bringToFront();
        await expect(second.getByRole('heading', { name: answer.name })).toBeVisible();
        await page.bringToFront();
        await expect(page.getByText(answer.description)).toBeVisible();
        expect(calls).toBe(1);
    } finally {
        origin.close();
        origin.closeAllConnections();
    }
});

test('lost reply requires deliberate retry, a safety refusal is terminal', async ({ page }) => {
    let calls = 0;
    await enable(page, async () => {
        if (++calls === 1) throw new Error('lost');
        return { status: 422, data: { code: 'unsafe' } };
    });
    await upload(page, true);
    await expect(page.getByText(/自動では再送しません/)).toBeVisible();
    await page.reload();
    await expect(page.getByText(/自動では再送しません/)).toBeVisible();
    expect(calls).toBe(1);
    await menu(page);
    await page
        .getByRole('group', { name: '写真の操作' })
        .getByRole('button', { name: '写真全体をもう一度送る' })
        .click();
    await expect(page.getByText('安全性を確認できません')).toBeVisible();
    await menu(page);
    await expect(page.getByText('この写真は再送できません。')).toBeVisible();
    await expect(page.getByRole('button', { name: '写真全体をもう一度送る' })).toHaveCount(0);
    expect(calls).toBe(2);
});

test('late responses cannot resurrect deleted photos', async ({ page }) => {
    let done!: () => void;
    const delay = new Promise<void>((r) => {
        done = r;
    });
    let start!: () => void;
    const sent = new Promise<void>((r) => {
        start = r;
    });
    await enable(page, async () => {
        start();
        await delay;
        return { status: 200, data: answer };
    });
    await upload(page, true);
    await sent;
    page.once('dialog', (d) => {
        expect(d.message()).toContain('削除は取り消せません。端末の写真アプリには影響しません。');
        return d.accept();
    });
    await menu(page);
    await expect(page.getByText('調べ終わると編集できます。')).toBeVisible();
    await expect(page.getByRole('group', { name: '写真の操作' }).getByRole('button')).toHaveCount(1);
    await page.getByText('図鑑から削除').click();
    await expect(page.getByText(/下の「撮る・選ぶ」から追加できます/)).toBeVisible();
    done();
    await page.waitForFunction(async () => {
        const db = await new Promise<IDBDatabase>((resolve) => {
            const r = indexedDB.open('LensClip');
            r.onsuccess = () => resolve(r.result);
        });
        const count = db.transaction('photos').objectStore('photos').count();
        db.close();
        return new Promise<boolean>((resolve) => {
            count.onsuccess = () => resolve(count.result === 0);
        });
    });
    await page.reload();
    await expect(page.getByText(/下の「撮る・選ぶ」から追加できます/)).toBeVisible();
});

test('a busy response retries only after waiting and never creates another photo', async ({ page }) => {
    let calls = 0;
    await enable(page, async () =>
        ++calls === 1 ? { status: 429, data: { code: 'busy' } } : { status: 200, data: answer },
    );
    await upload(page, true);
    await expect(page.getByText('再試行待ち', { exact: true })).toBeVisible();
    const first = page.url();
    await page.reload();
    await expect(page.getByRole('heading', { name: answer.name })).toBeVisible();
    expect(page.url()).toBe(first);
    expect(calls).toBe(2);
    await page.getByText('図鑑へ戻る').click();
    await expect(page.locator('main img')).toHaveCount(1);
});

test('unconfigured Worker and invalid archives leave local data intact', async ({ page, request }) => {
    const endpoint = 'http://127.0.0.1:8795';
    const response = await request.post(endpoint + '/api/analyze', {
        headers: { Origin: 'https://unrelated.example', 'Content-Type': 'image/jpeg' },
        data: Buffer.from('invalid'),
    });
    expect(response.status()).toBe(403);
    await page.goto('/');
    await upload(page);
    await expect(page.getByText('図鑑に保存しました')).toBeVisible();
    await settings(page);
    await page.getByRole('link', { name: 'バックアップと機種変更' }).click();
    await page
        .locator('input[accept=".zip"]')
        .setInputFiles({ name: 'invalid.zip', mimeType: 'application/zip', buffer: Buffer.from('invalid') });
    await expect(page.getByText(/復元できませんでした。LensClipで作成したバックアップ/)).toBeVisible();
    await page.goto('/#/library');
    await expect(page.locator('main img')).toHaveCount(1);
});

test('unnamed photos have distinct accessible links and can be named from the detail page', async ({
    page,
}) => {
    await page.goto('/');
    await expect(camera(page)).toBeVisible();
    await expect(page.getByText(/名前はあとから|分析中・待機/)).toHaveCount(0);
    await expect(page.getByText(/AI送信オフ|縮小した写真をAIに送ります/)).toHaveCount(0);
    await page.locator('input[accept="image/*"]').setInputFiles([photo, { ...photo, name: 'second.png' }]);
    await expect(page.getByRole('button', { name: '日付' })).toBeVisible();
    // The first save opens the library. Wait for both writes before navigating.
    await expect(page.getByText('2枚', { exact: true })).toBeVisible();
    await page.goto('/#/magazine');
    await expect(page.locator('main a[href^="#/photo/"]')).toHaveCount(0);
    await expect(page.getByText(/調べ終わった写真が月ごとに/)).toBeVisible();
    await page.goto('/#/library');
    for (const route of ['library', '']) {
        if (route !== 'library') await page.goto('/#/' + route);
        const cards = page.getByRole('link', { name: /名前なし、.*時.*分に追加した写真/ });
        await expect(cards).toHaveCount(2);
        await expect(cards.first()).toHaveAccessibleName(/、1枚目$/);
        await expect(cards.last()).toHaveAccessibleName(/、2枚目$/);
        await expect(page.getByText(/名前をつける|名前のない発見|名前はあとから/)).toHaveCount(0);
    }
    await page.getByRole('link', { name: /追加した写真、1枚目/ }).click();
    await expect(page.getByRole('heading', { name: '写真の詳細' })).toBeVisible();
    await expect(page.getByText('未分類')).toHaveCount(0);
    await edit(page);
    await expect(page.getByLabel('カテゴリ').locator('option:checked')).toHaveText('未分類');
    await page.getByText('ホームへ戻る').click();
    await page.getByText('図鑑を見る').click();
    await page.getByRole('button', { name: '地図' }).click();
    await expect(page.getByText(/撮影場所を記録した写真がありません/)).toBeVisible();
    await page.locator('main').getByRole('link', { name: '設定', exact: true }).click();
    await expect(page.getByRole('switch')).not.toBeChecked();
    await expect(page.locator('main')).not.toContainText(/AI|ZIP|使用量|自動削除/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});

test('trial has one optional preference and no naming step or empty quiz', async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 650 });
    await page.goto('/#/settings');
    await expect(page.getByRole('switch')).toHaveCount(1);
    await expect(page.getByRole('switch')).not.toBeChecked();
    await expect(page.locator('main')).not.toContainText(/AI|ZIP|使用量|自動削除/);
    await page.screenshot({ path: info.outputPath('settings.png'), scale: 'css' });
    await page.getByText('撮影場所を保存', { exact: true }).click();
    await expect(page.getByRole('switch')).toBeChecked();
    await page.reload();
    await expect(page.getByRole('switch')).toBeChecked();
    await page.screenshot({ path: info.outputPath('gps.png'), scale: 'css' });
    await upload(page);
    await expect(page.getByText('図鑑に保存しました')).toBeVisible();
    await expect(page.locator('main')).not.toContainText(/名前をつける|AIの設定/);
    await expect(page.getByRole('button', { name: '記録を編集' })).not.toBeVisible();
    await page.goto('/');
    await expect(page.locator('main img')).toBeVisible();
    await expect(page.getByText('発見クイズ')).toHaveCount(0);
    await settings(page);
    await page.getByText('バックアップと機種変更').click();
    await expect(page.getByRole('button', { name: 'ファイルから復元' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await page.screenshot({ path: info.outputPath('backup.png'), scale: 'css', fullPage: true });
});

test('production asks once on either entry, preserves spelling edits and retires wrong facts', async ({
    page,
}, info) => {
    let calls = 0;
    await enable(page, async () => {
        calls++;
        return { status: 200, data: answer };
    });
    await page.locator('nav button').click();
    await expect(page.getByRole('dialog')).toContainText('Google');
    await page.screenshot({ path: info.outputPath('consent.png'), scale: 'css' });
    await page.getByRole('button', { name: 'やめる' }).click();
    expect(calls).toBe(0);
    await upload(page, true);
    await expect(page.getByText(answer.description)).toBeVisible();
    await edit(page);
    await page.getByLabel('名前', { exact: true }).fill('ヒマワリ');
    await page.getByText('保存する').click();
    await expect(page.getByText(answer.description)).toBeVisible();
    await edit(page);
    await page.getByLabel('名前', { exact: true }).fill('すみれ');
    await page.getByLabel('別のものに訂正する').check();
    await page.getByText('保存する').click();
    await expect(page.getByText('前の判定')).toBeVisible();
    await expect(page.getByText(answer.description)).not.toBeVisible();
    await page.goto('/#/quiz');
    await page.getByText('タップして答えを見る').click();
    await expect(page.getByText('すみれ', { exact: true })).toBeVisible();
    await expect(page.getByText(answer.description)).toHaveCount(0);
    await page.goto('/#/magazine');
    await expect(page.getByText('すみれ', { exact: true })).toBeVisible();
    await expect(page.getByText(answer.description)).toHaveCount(0);
    await page.reload();
    await upload(page);
    await expect(page.getByRole('heading', { name: answer.name })).toBeVisible();
    expect(calls).toBe(2);
});

test('offline cancellation leaves a photo without sending it on reconnect', async ({ page }) => {
    let calls = 0;
    await enable(page, async () => {
        calls++;
        return { status: 200, data: answer };
    });
    await page.evaluate(() => {
        Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
        window.dispatchEvent(new Event('offline'));
    });
    await upload(page, true);
    await expect(page.getByText('分析待ち', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'ホーム', exact: true }).click();
    await expect(page.getByText('結果待ち 1件')).toBeVisible();
    await page.getByRole('link', { name: '図鑑を見る', exact: true }).click();
    await page.getByRole('button', { name: '結果待ちの写真 1件 →' }).click();
    await page.locator('main a[href^="#/photo/"]').click();
    await page.getByRole('button', { name: '送信を取り消す' }).click();
    await expect(page.getByText('図鑑に保存しました')).toBeVisible();
    await page.evaluate(() => {
        Reflect.deleteProperty(navigator, 'onLine');
        window.dispatchEvent(new Event('online'));
    });
    await upload(page);
    await expect(page.getByRole('heading', { name: answer.name })).toBeVisible();
    await page.goto('/#/library');
    await expect(page.locator('main img')).toHaveCount(2);
    expect(calls).toBe(1);
});

test('trial and restored photos are never uploaded implicitly; one photo can be chosen', async ({ page }) => {
    await page.goto('/');
    await upload(page);
    await expect(page.getByText('図鑑に保存しました')).toBeVisible();
    const saved = page.url();
    await page.goto('/#/settings/backup');
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: '写真と記録をファイルに保存' }).click();
    const path = await (await download).path();
    await page.goto('/#/settings');
    await page.getByText('この図鑑を削除').click();
    await page.getByRole('button', { name: '削除する' }).click();
    await expect(page.getByText('このブラウザの図鑑と設定を削除しました。')).toBeVisible();
    await upload(page);
    await expect(page.getByText('図鑑に保存しました')).toBeVisible();
    let calls = 0;
    await enable(page, async () => {
        calls++;
        return { status: 422, data: { code: 'unidentified' } };
    });
    await page.goto('/#/settings/backup');
    await page.locator('input[accept=".zip"]').setInputFiles(path);
    await expect(page.getByText('写真と記録を1件追加しました。')).toBeVisible();
    await page.goto(saved);
    await menu(page);
    await page.getByText('この写真を調べる').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(calls).toBe(0);
    await page.getByRole('button', { name: '同意してこの写真を送る' }).click();
    await expect(page.getByText('名前は分かりませんでした。')).toBeVisible();
    await expect(frameToggle(page)).toHaveCount(0);
    await expect(page.getByText('別の写真で調べる')).toHaveCount(0);
    await page.goto('/#/library');
    await expect(page.locator('main img')).toHaveCount(2);
    expect(calls).toBe(1);
});

for (const schema of [1, 2])
    test(
        'upgrading v' + schema + ' preserves photos without inheriting AI consent or jobs',
        async ({ page }) => {
            await page.goto('/api/status');
            await page.evaluate(async (schema) => {
                const bytes = await (await fetch('/icon-192.png')).arrayBuffer();
                await new Promise<void>((resolve, reject) => {
                    // Dexie schema 1 corresponds to IndexedDB version 10.
                    const request = indexedDB.open('LensClip', schema * 10);
                    request.onerror = () => reject(request.error);
                    request.onupgradeneeded = () => {
                        const old = request.result;
                        const photos = old.createObjectStore('photos', { keyPath: 'id' });
                        photos.createIndex('created', 'created');
                        photos.createIndex('phase', 'phase');
                        photos.createIndex('[phase+due]', ['phase', 'due']);
                        old.createObjectStore('settings', { keyPath: 'id' }).add({
                            id: 'device',
                            gps: true,
                            ...(schema === 1 ? { ai: true } : { consentVersion: 1 }),
                        });
                        const id = crypto.randomUUID();
                        for (const table of ['images', 'thumbs'])
                            old.createObjectStore(table, { keyPath: 'id' }).add({ id, bytes });
                        photos.add({
                            id,
                            created: Date.now() - 10000,
                            title: '旧版の写真',
                            phase: 'pending',
                            attempts: 0,
                            due: 0,
                            gps: null,
                            category: null,
                            tags: [],
                            result: null,
                        });
                    };
                    request.onsuccess = () => {
                        request.result.close();
                        resolve();
                    };
                });
            }, schema);
            let calls = 0;
            await enable(page, async () => {
                calls++;
                return { status: 200, data: answer };
            });
            await settings(page);
            await expect(page.getByRole('switch')).toBeChecked();
            await upload(page, true);
            await expect(page.getByRole('heading', { name: answer.name })).toBeVisible();
            await page.goto('/#/library');
            await page.getByText('旧版の写真').click();
            await expect(page.getByText('図鑑に保存しました')).toBeVisible();
            await expect(page.locator('main img')).toBeVisible();
            expect(calls).toBe(1);
        },
    );

test.describe('photo location', () => {
    test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

    test('the saved location is shown only on its photo and disappears when removed', async ({
        page,
    }, info) => {
        const tiles: string[] = [];
        const google: string[] = [];
        let failTiles = true;
        await page.route('https://tile.openstreetmap.org/**', (route) => {
            tiles.push(route.request().url());
            return failTiles
                ? route.fulfill({ status: 503, headers: { 'Cache-Control': 'no-store' } })
                : route.fulfill({ contentType: 'image/png', body: photo.buffer });
        });
        await page.route('https://www.google.com/maps**', (route) => {
            google.push(route.request().url());
            return route.abort();
        });
        await enable(page, async () => ({ status: 200, data: answer }));
        const jpeg = await page.evaluate(
            () => document.createElement('canvas').toDataURL('image/jpeg').split(',')[1],
        );
        // Attach a synthetic GPS EXIF segment to a decodable image.
        const located = {
            name: 'location.jpg',
            mimeType: 'image/jpeg',
            buffer: Buffer.concat([wrap(tiff()).subarray(0, -2), Buffer.from(jpeg, 'base64').subarray(2)]),
        };
        const heading = page.getByRole('heading', { name: 'みつけたばしょ' });
        const link = page.getByRole('link', { name: /Google マップでひらく/ });
        await upload(page, true, located);
        await expect(page.getByRole('heading', { name: answer.name })).toBeVisible();
        await expect(heading).toHaveCount(0);
        await expect(link).toHaveCount(0);

        await settings(page);
        await page.getByText('撮影場所を保存', { exact: true }).click();
        await expect(page.getByRole('switch')).toBeChecked();
        await upload(page, false, located);
        await expect(page.getByRole('heading', { name: answer.name })).toBeVisible();
        await expect(heading).toBeVisible();
        await expect(heading).not.toBeInViewport();
        await expect(page.getByText('撮影場所あり')).toHaveCount(0);
        expect(tiles).toHaveLength(0);
        await expect(link).toHaveAttribute('href', 'https://www.google.com/maps?q=35.5,139.75');
        await expect(link).toHaveAttribute('rel', /noreferrer/);
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        const retry = page.getByRole('button', { name: 'もう一度読み込む' });
        await expect(retry).toBeVisible();
        failTiles = false;
        await retry.click();
        const tile = page.locator('.leaflet-tile-loaded').first();
        await expect(tile).toBeVisible();
        await expect(page.getByRole('link', { name: 'OpenStreetMap' })).toBeVisible();
        expect(tiles.length).toBeGreaterThan(0);
        expect(
            tiles.every((url) => /^https:\/\/tile\.openstreetmap\.org\/15\/\d+\/\d+\.png$/.test(url)),
        ).toBe(true);
        const box = (await link.boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual((await page.locator('nav button').boundingBox())!.y);
        await page.screenshot({ path: info.outputPath('photo-location.png'), scale: 'css' });
        expect(google).toHaveLength(0);

        await page.evaluate(() => {
            Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
            window.dispatchEvent(new Event('offline'));
        });
        await expect(page.getByText('地図を見るにはインターネット接続が必要です。')).toBeVisible();
        await expect(tile).toHaveCount(0);
        await page.evaluate(() => {
            Reflect.deleteProperty(navigator, 'onLine');
            window.dispatchEvent(new Event('online'));
        });
        await heading.scrollIntoViewIfNeeded();
        await expect(tile).toBeVisible();
        await edit(page);
        await page.getByLabel('この記録から撮影場所を削除').check();
        await page.getByRole('button', { name: '保存する', exact: true }).click();
        await expect(page.getByRole('heading', { name: answer.name })).toBeVisible();
        await expect(heading).toHaveCount(0);
        await expect(link).toHaveCount(0);
        await page.reload();
        await expect(page.getByRole('heading', { name: answer.name })).toBeVisible();
        await expect(heading).toHaveCount(0);
    });
});

test('settings shows the installed version below the actions, even offline', async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/');
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await settings(page);
    const version = page.getByText(/^バージョン \d{4}\.\d{2}\.\d{2}\.\d{4}$/);
    await expect(version).toBeVisible();
    const text = await version.innerText();
    const remove = (await page.getByRole('button', { name: 'この図鑑を削除' }).boundingBox())!;
    const box = (await version.boundingBox())!;
    expect(box.y).toBeGreaterThan(remove.y + remove.height);
    expect(box.y + box.height).toBeLessThan((await page.locator('nav button').boundingBox())!.y);
    await page.screenshot({ path: info.outputPath('settings-version.png'), scale: 'css' });
    await page.getByText('バックアップと機種変更').click();
    await expect(version).toHaveCount(0);
    await page.context().setOffline(true);
    await page.getByText('設定に戻る').click();
    await expect(version).toHaveText(text);
});

test('storage answers where photos go and leads straight to a backup', async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 650 });
    await page.goto('/');
    await expect(camera(page)).toBeVisible();
    await expect(page.getByText('Safariの図鑑を引き継ぐには')).toHaveCount(0);
    await upload(page);
    await expect(page.getByText('図鑑に保存しました')).toBeVisible();
    await settings(page);
    await page.getByRole('link', { name: '写真とデータの扱い' }).click();
    const storage = page.getByRole('region', { name: '図鑑の保存先' });
    await expect(storage).toHaveText(
        [
            '図鑑の保存先',
            '写真と記録はこの端末に保存されます。ほかの端末には同期されません。',
            '大切な記録は、定期的にバックアップしてください。',
            'バックアップと機種変更',
        ].join(''),
    );
    await expect(page.locator('main')).not.toContainText(/同じブラウザ|空き容量|ホーム画面|Safari/);
    const backup = storage.getByRole('link', { name: 'バックアップと機種変更' });
    await expect(backup).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await page.screenshot({ path: info.outputPath('storage.png'), scale: 'css' });
    await backup.click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: '写真と記録をファイルに保存' }).click();
    expect((await download).suggestedFilename()).toMatch(/^LensClip-.*\.zip$/);
});

test('Safari transfer help is optional and only on the first empty standalone visit', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await page.goto('/');
    const transfer = page.getByText('Safariの図鑑を引き継ぐには');
    const restore = page.getByRole('link', { name: '復元画面を開く' });
    await expect(transfer).toBeVisible();
    await expect(restore).not.toBeVisible();
    await transfer.click();
    await restore.click();
    await expect(page.getByRole('button', { name: 'ファイルから復元' })).toBeVisible();
    await page.goto('/');
    await page.reload();
    await expect(camera(page)).toBeVisible();
    await expect(transfer).toHaveCount(0);
    await upload(page);
    await expect(page.getByText('図鑑に保存しました')).toBeVisible();
    await page.evaluate(() => localStorage.clear());
    await page.goto('/');
    await expect(page.locator('main img')).toBeVisible();
    await expect(transfer).toHaveCount(0);
});

test('in selection mode a tap previews the crop and only the selected region is sent and mapped back to the photo', async ({
    page,
}, info) => {
    let calls = 0;
    await enable(page, async () => {
        if (++calls === 1) return { status: 200, data: answer };
        return {
            status: 200,
            data: {
                ...answer,
                name: 'アゲハ',
                description: '花の上の蝶です。',
                box_2d: [100, 200, 900, 800],
            },
        };
    });
    const png = await page.evaluate(() => {
        (window as any).outgoing = [];
        const c = document.createElement('canvas');
        c.width = 800;
        c.height = 400;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#517049';
        ctx.fillRect(0, 0, 800, 400);
        ctx.fillStyle = '#ffdb55';
        ctx.fillRect(80, 80, 480, 240);
        ctx.fillStyle = '#fbf9eb';
        ctx.fillRect(660, 30, 90, 70);
        return c.toDataURL().split(',')[1];
    });
    const picker = page.waitForEvent('filechooser');
    await camera(page).click();
    await expect(page.getByRole('dialog')).toContainText('18歳以上');
    await expect(page.getByRole('dialog')).toContainText('Gemini');
    await expect(page.getByRole('dialog')).not.toContainText('Vision');
    await page.getByRole('button', { name: '同意して写真を選ぶ' }).click();
    await (await picker).setFiles({ ...photo, buffer: Buffer.from(png, 'base64') });
    await expect(page.getByText(answer.description)).toBeVisible();
    const target = page.getByRole('button', { name: '写真の中で調べたいものを選ぶ' });
    const frame = page.getByTestId('subject-frame');
    await expect(frame).toBeVisible();
    const rect = (await frameToggle(page).boundingBox())!;
    const before = (await frame.boundingBox())!;
    expect(Math.abs(before.x - rect.x - rect.width * 0.1)).toBeLessThan(2);
    const pos = { x: Math.round(rect.width * 0.9), y: Math.round(rect.height * 0.11) };
    await chooseRegion(page);
    await target.click({ position: pos });
    await page.getByRole('button', { name: 'やめる' }).click();
    expect(calls).toBe(1);
    await expect(frameToggle(page)).toBeVisible();
    await chooseRegion(page);
    await target.click({ position: pos });
    // Revealing the confirm button can scroll the document. Compare the two
    // frames in the photo's coordinate system, independent of the viewport.
    const relativeFrame = (locator: ReturnType<Page['locator']>) =>
        locator.evaluate((el) => {
            const image = document.querySelector('main img')!.getBoundingClientRect();
            const frame = el.getBoundingClientRect();
            return { x: frame.x - image.x, y: frame.y - image.y, width: frame.width, height: frame.height };
        });
    const preview = await relativeFrame(page.getByTestId('selection-frame'));
    await page.screenshot({ path: info.outputPath('crop.png'), scale: 'css' });
    expect(calls).toBe(1);
    await page.getByRole('button', { name: 'この範囲を調べる' }).click();
    await expect(page.getByRole('heading', { name: 'アゲハ' })).toBeVisible();
    const requests = await page.evaluate(() => (window as any).outgoing);
    expect(requests[0]).toEqual([800, 400, null]);
    expect(requests[1][0]).toBeGreaterThan(245);
    expect(requests[1][0]).toBeLessThan(270);
    expect(requests[1][1]).toBeLessThan(140);
    expect(requests[1][2]).toMatch(/^\d+,\d+$/);
    await page.reload();
    await expect(frame).toBeVisible();
    const after = await relativeFrame(frame);
    expect(Math.abs(after.x - preview.x - 0.2 * preview.width)).toBeLessThan(2);
    expect(Math.abs(after.y - preview.y - 0.1 * preview.height)).toBeLessThan(2);
    expect(Math.abs(after.width - 0.6 * preview.width)).toBeLessThan(2);
    expect(Math.abs(after.height - 0.8 * preview.height)).toBeLessThan(2);
    await expect(page.getByText('前の判定')).toBeVisible();
    await expect(page.locator('main img')).toHaveJSProperty('naturalWidth', 800);
    await page.goto('/#/library');
    await expect(page.locator('main img')).toHaveCount(1);
    expect(calls).toBe(2);
});

test('a failed crop keeps the earlier answer, retries the crop only and stops on a safety refusal', async ({
    page,
}) => {
    let calls = 0;
    await enable(page, async () => {
        if (++calls === 1) return { status: 200, data: answer };
        return calls === 2
            ? { status: 502, data: { code: 'unconfirmed' } }
            : { status: 422, data: { code: 'unsafe' } };
    });
    await page.evaluate(() => {
        (window as any).outgoing = [];
    });
    await upload(page, true);
    const target = page.getByRole('button', { name: '写真の中で調べたいものを選ぶ' });
    await expect(page.getByText(answer.description)).toBeVisible();
    await chooseRegion(page);
    await target.press('ArrowRight');
    await page.getByRole('button', { name: 'この範囲を調べる' }).click();
    await expect(page.getByText('結果を確認できません')).toBeVisible();
    await expect(page.getByText(answer.description)).toBeVisible();
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: '同じ範囲をもう一度送る' }).click();
    await expect(page.getByText('安全性を確認できません')).toBeVisible();
    await expect(target).toHaveCount(0);
    expect(calls).toBe(3);
    const outgoing = await page.evaluate(() => (window as any).outgoing);
    expect(outgoing[1][0]).toBeLessThan(outgoing[0][0]);
    expect(outgoing[2]).toEqual(outgoing[1]);
});

async function emulateSafeArea(page: Page, top: number, bottom: number) {
    await page.addStyleTag({
        content: `
            :root { --safe-top: ${top}px; --safe-bottom: ${bottom}px; }
            .safe-area-top { padding-top: var(--safe-top); }
            .safe-area-bottom { padding-bottom: var(--safe-bottom); }
        `,
    });
}

test('mobile discovery grid and detail preserve photo, badge and name positions', async ({ page }, info) => {
    const viewport = { width: 390, height: 844 };
    await page.setViewportSize(viewport);
    const description = 'ひまわりは、夏に大きな黄色い花を咲かせるよ。';
    await enable(page, async () => ({ status: 200, data: { ...answer, description } }));
    await emulateSafeArea(page, 47, 34);
    const picker = page.waitForEvent('filechooser');
    await camera(page).click();
    await page.getByRole('button', { name: '同意して写真を選ぶ' }).click();
    await (await picker).setFiles([photo, { ...photo, name: 'second.png' }, { ...photo, name: 'third.png' }]);
    const cards = page.locator('main a[href^="#/photo/"]');
    await expect(cards).toHaveCount(3);
    await expect(cards.filter({ hasText: answer.name })).toHaveCount(3);
    const box = async (locator: ReturnType<Page['locator']>) => {
        await expect(locator).toBeVisible();
        return (await locator.boundingBox())!;
    };
    const first = await box(cards.first().locator('img'));
    const second = await box(cards.nth(1));
    const third = await box(cards.nth(2));
    // The first row starts in the top half and the next row is easy to spot above the camera.
    const cameraTop = (await box(page.locator('nav button'))).y;
    expect(first.y).toBeLessThan(viewport.height / 2);
    expect(third.y + third.height / 2).toBeLessThan(cameraTop);
    expect(second.x).toBeGreaterThan(first.x + first.width);
    expect(third.y).toBeGreaterThan(first.y + first.height);
    expect((await box(cards.first().getByText('しょくぶつ', { exact: true }))).y).toBeLessThan(first.y + 30);
    expect((await box(cards.first().getByText(answer.name))).y).toBeGreaterThan(first.y + first.height);
    await page.screenshot({ path: info.outputPath('library-mobile.png'), scale: 'css' });
    await cards.first().click();
    const heading = await box(page.getByRole('heading', { name: answer.name }));
    const image = await box(page.getByAltText(answer.name, { exact: true }));
    const badge = await box(page.getByRole('button', { name: 'しょくぶつ' }));
    expect(badge.x).toBeLessThan(image.x + 20);
    expect(badge.y).toBeLessThan(image.y + 20);
    expect(heading.y).toBeGreaterThan(image.y + image.height);
    const readAloud = await box(page.getByText(description));
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect(readAloud.y + readAloud.height).toBeLessThanOrEqual(cameraTop);
    await page.screenshot({ path: info.outputPath('detail-mobile.png'), scale: 'css' });
    await page.getByRole('link', { name: 'ホーム', exact: true }).click();
    await expect(cards).toHaveCount(3);
    const recent = await box(cards.first());
    expect(recent.y).toBe((await box(cards.last())).y);
    expect(recent.y + recent.height).toBeLessThan(viewport.height / 2);
    await page.screenshot({ path: info.outputPath('home-mobile.png'), scale: 'css' });
});

for (const height of [400, 600]) {
    test(`portrait selection fills the available width without cropping (300×${height})`, async ({
        page,
    }, info) => {
        await enable(page, async () => ({ status: 200, data: answer }));
        // Geometry is independent of the pulse duration, which has its own animation tests.
        await page.addStyleTag({ content: '.recognition-pulse {animation-play-state:paused!important}' });
        const data = await page.evaluate((h) => {
            const c = document.createElement('canvas');
            c.width = 300;
            c.height = h;
            const ctx = c.getContext('2d')!;
            ctx.fillStyle = 'green';
            ctx.fillRect(0, 0, 300, h);
            return c.toDataURL().split(',')[1];
        }, height);
        const picker = page.waitForEvent('filechooser');
        await camera(page).click();
        await page.getByRole('button', { name: '同意して写真を選ぶ' }).click();
        await (await picker).setFiles({ ...photo, buffer: Buffer.from(data, 'base64') });
        await expect(page.getByRole('heading', { name: answer.name })).toBeVisible();
        const target = page.getByRole('button', { name: '写真の中で調べたいものを選ぶ' });
        await expect(frameToggle(page)).toBeVisible();
        await expect
            .poll(async () => {
                const r = (await frameToggle(page).boundingBox())!;
                return Math.abs((r.width * height) / 300 - r.height);
            })
            .toBeLessThan(2);
        const rect = (await frameToggle(page).boundingBox())!;
        const photoArea = (await page
            .getByRole('heading', { name: answer.name })
            .locator('..')
            .boundingBox())!;
        const image = (await page.getByAltText(answer.name, { exact: true }).boundingBox())!;
        expect(Math.abs(image.x - photoArea.x)).toBeLessThan(2);
        expect(Math.abs(image.width - photoArea.width)).toBeLessThanOrEqual(2);
        expect(image).toEqual(rect);
        expect(photoArea.y).toBeGreaterThanOrEqual(image.y + image.height);
        const frame = (await page.getByTestId('subject-frame').boundingBox())!;
        expect(Math.abs(frame.x - rect.x - rect.width * 0.1)).toBeLessThan(2);
        expect(Math.abs(frame.y - rect.y - rect.height * 0.2)).toBeLessThan(2);
        await page.screenshot({ path: info.outputPath('portrait.png'), scale: 'css', fullPage: true });
        await menu(page);
        await page.getByRole('button', { name: '範囲を選んで調べる' }).click();
        await expect(page.getByText('画像で見比べる')).toHaveCount(0);
        await target.click({ position: { x: 10, y: 10 } });
        const corner = await page.getByTestId('selection-frame').evaluate((element) => {
            const r = element.getBoundingClientRect();
            const image = document.querySelector('main img')!.getBoundingClientRect();
            return [r.left - image.left, r.top - image.top];
        });
        expect(corner).toEqual([0, 0]);
        await page.getByRole('button', { name: 'やめる' }).click();
        await expect(page.getByText('画像で見比べる')).toBeVisible();
    });
}

test('an unidentified photo stays in the library without asking for a replacement', async ({
    page,
}, info) => {
    let calls = 0;
    await enable(page, async () =>
        ++calls === 1 ? { status: 422, data: { code: 'unidentified' } } : { status: 200, data: answer },
    );
    await upload(page, true);
    await expect(page.getByText('名前は分かりませんでした。')).toBeVisible();
    await expect(page.getByText('図鑑に保存しました')).toBeVisible();
    await expect(page.getByText(/別の写真|調べる範囲を選ぶ|撮り直し/)).toHaveCount(0);
    await expect(page.getByText('範囲を選んで調べる')).not.toBeVisible();
    await expect(page.getByText('写真全体を調べ直す')).not.toBeVisible();
    const saved = await page.getByText('図鑑に保存しました').boundingBox();
    const added = await page
        .locator('main')
        .getByText(/^\d{4}年\d+月\d+日$/)
        .boundingBox();
    expect(Math.abs(added!.y - saved!.y)).toBeLessThan(10);
    await page.screenshot({ path: info.outputPath('saved-without-name.png'), scale: 'css' });
    const href = page.url();
    await page.getByText('ホームへ戻る').click();
    await page.getByText('図鑑を見る').click();
    await expect(page.locator('main img')).toHaveCount(1);
    await expect(page.getByText(/判定できませんでした|名前は分かりませんでした/)).toHaveCount(0);
    await page.locator('main img').click();
    await page.reload();
    await expect(page.getByText('名前は分かりませんでした。')).toBeVisible();
    expect(calls).toBe(1);
    await menu(page);
    await page.getByRole('button', { name: '写真全体を調べ直す' }).click();
    await expect(page.getByRole('heading', { name: answer.name })).toBeVisible();
    await expect(page.getByText('名前は分かりませんでした。')).toHaveCount(0);
    expect(calls).toBe(2);
    expect(page.url()).toBe(href);
    await page.getByText('図鑑へ戻る').click();
    await expect(page.locator('main img')).toHaveCount(1);
});

test('an unidentified crop keeps the earlier discovery and retries only that region', async ({ page }) => {
    let calls = 0;
    await enable(page, async () =>
        ++calls === 2 ? { status: 422, data: { code: 'unidentified' } } : { status: 200, data: answer },
    );
    await page.evaluate(() => {
        (window as any).outgoing = [];
    });
    await upload(page, true);
    await expect(page.getByText(answer.description)).toBeVisible();
    await expect(page.getByText(/別の写真|調べる範囲を選ぶ/)).toHaveCount(0);
    await chooseRegion(page);
    await page.getByRole('button', { name: '写真の中で調べたいものを選ぶ' }).click();
    await page.getByRole('button', { name: 'この範囲を調べる' }).click();
    await expect(page.getByText(/元の記録を残しました/)).toBeVisible();
    await expect(page.getByText(answer.description)).toBeVisible();
    await expect(page.getByText('別の写真で調べる')).toHaveCount(0);
    await menu(page);
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: '同じ範囲を調べ直す' }).click();
    await expect(page.getByText(/元の記録を残しました/)).toHaveCount(0);
    await expect.poll(() => calls).toBe(3);
    const sent = await page.evaluate(() => (window as any).outgoing);
    expect(sent[1][2]).not.toBeNull();
    expect(sent[2]).toEqual(sent[1]);
});

test.describe('photo menu on touch screens', () => {
    test.use({ hasTouch: true });
    test('each row is an action, and editing and reanalysis work from the entire row', async ({
        page,
    }, info) => {
        let calls = 0;
        await enable(page, async () => ({
            status: 200,
            data: ++calls === 1 ? answer : { ...answer, name: 'ヒマワリ' },
        }));
        await upload(page, true);
        await expect(page.getByText(answer.description)).toBeVisible();
        const trigger = page.getByLabel('写真のメニュー');
        const actions = page.getByRole('group', { name: '写真の操作' });
        await trigger.tap();
        const rows = actions.getByRole('button');
        await expect(rows).toHaveText([
            '記録を編集',
            '写真全体を調べ直す',
            '範囲を選んで調べる',
            '図鑑から削除',
        ]);
        const weights = await rows.evaluateAll((elements) =>
            elements.map((e) => getComputedStyle(e).fontWeight),
        );
        expect(new Set(weights).size).toBe(1);
        for (const row of await rows.all()) {
            await expect(row).toBeEnabled();
            await expect(row.locator('svg')).toHaveCount(1);
            const rect = (await row.boundingBox())!;
            expect(rect.height).toBeGreaterThanOrEqual(48);
            expect(rect.width).toBeGreaterThan(230);
        }
        await page.screenshot({ path: info.outputPath('photo-menu.png'), scale: 'css' });
        await rows.first().tap({ position: { x: 5, y: 26 } });
        await expect(page.getByLabel('名前', { exact: true })).toHaveValue(answer.name);
        await page.getByRole('button', { name: 'キャンセル' }).tap();
        await trigger.tap();
        await page.touchscreen.tap(25, 300);
        await expect(actions).not.toBeVisible();
        await expect(page.getByText('この範囲を調べる')).toHaveCount(0);
        await trigger.tap();
        page.once('dialog', (d) => d.dismiss());
        await actions.getByText('写真全体を調べ直す').tap();
        expect(calls).toBe(1);
        await trigger.tap();
        page.once('dialog', (d) => d.accept());
        await actions.getByText('写真全体を調べ直す').tap({ position: { x: 232, y: 26 } });
        await expect(page.getByRole('heading', { name: 'ヒマワリ' })).toBeVisible();
        expect(calls).toBe(2);
    });
});

test.describe('recognition frame', () => {
    test.use({ hasTouch: true });
    test('pulses twice on opening, toggles locally and never hides a crop preview', async ({
        page,
    }, info) => {
        let calls = 0;
        await enable(page, async () => {
            calls++;
            return { status: 200, data: answer };
        });
        await upload(page, true);
        const frame = page.getByTestId('subject-frame');
        const toggle = frameToggle(page);
        await expect(frame).toBeVisible();
        await expect(toggle).toHaveAttribute('aria-pressed', 'true');
        const opacity = await frame.evaluate((el) => {
            const [pulse] = el.getAnimations();
            const { duration, iterations } = pulse.effect!.getTiming();
            pulse.pause();
            const levels = [0, 0.4, 1, 1.4, 1.99].map((step) => {
                pulse.currentTime = Number(duration) * step;
                return Number(getComputedStyle(el).opacity);
            });
            pulse.currentTime = Number(duration) * 0.4;
            pulse.play();
            return { iterations, levels };
        });
        expect(opacity.iterations).toBe(2);
        expect(opacity.levels.map((level) => level > 0.5)).toEqual([false, true, false, true, false]);
        await page.screenshot({ path: info.outputPath('recognized.png'), scale: 'css' });
        await expect(frame).toBeHidden({ timeout: 4500 });
        await expect(toggle).toHaveAttribute('aria-pressed', 'false');
        await page.screenshot({ path: info.outputPath('clean.png'), scale: 'css' });
        await toggle.tap();
        await expect(frame).toBeVisible();
        await expect(page.getByText('この範囲を調べる')).toHaveCount(0);
        await toggle.tap();
        await expect(frame).toBeHidden();
        await page.reload();
        await expect(frame).toBeVisible();
        // Tapping during the animation cancels automatic hiding.
        await toggle.tap();
        await expect(toggle).toHaveAttribute('aria-pressed', 'false');
        await toggle.tap();
        await page.waitForTimeout(2450);
        await expect(frame).toBeVisible();
        await expect(toggle).toHaveAttribute('aria-pressed', 'true');
        await toggle.press('Space');
        await expect(frame).toBeHidden();
        await chooseRegion(page);
        await expect(toggle).toHaveCount(0);
        await page.getByRole('button', { name: '写真の中で調べたいものを選ぶ' }).tap();
        const preview = page.getByTestId('selection-frame');
        await expect(preview).toBeVisible();
        await page.waitForTimeout(2450);
        await expect(preview).toBeVisible();
        await page.getByRole('button', { name: 'やめる' }).tap();
        await expect(toggle).toHaveAttribute('aria-pressed', 'false');
        await expect(frame).toBeHidden();
        expect(calls).toBe(1);
    });

    test('reduced motion shows a steady outline briefly', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await enable(page, async () => ({ status: 200, data: answer }));
        await upload(page, true);
        const frame = page.getByTestId('subject-frame');
        await expect(frame).toBeVisible();
        await expect(frame).toHaveCSS('opacity', '1');
        await expect(frame).toBeHidden({ timeout: 4500 });
        await expect(frameToggle(page)).toHaveAttribute('aria-pressed', 'false');
    });
});

test('the mobile footer covers the home indicator while photos scroll underneath', async ({ page }, info) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
    await page.goto('/');
    await expect(camera(page)).toBeVisible();
    await page
        .locator('input[accept="image/*"]')
        .setInputFiles(Array.from({ length: 6 }, (_, i) => ({ ...photo, name: i + '.png' })));
    await expect(page.getByText('6枚', { exact: true })).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'メインナビゲーション' });
    const cameraButton = nav.getByRole('button', { name: '写真を撮る・選ぶ' });
    // Playwright does not expose a physical iPhone home indicator.
    const inset = await page.addStyleTag({ content: '.safe-area-bottom { padding-bottom: 34px; }' });
    await expect(nav).toHaveCSS('padding-bottom', '34px');
    await expect(nav).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await page.evaluate(() => window.scrollTo(0, 100));
    const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    const bar = (await nav.boundingBox())!;
    expect(bar.x).toBe(0);
    expect(bar.width).toBe(viewport.width);
    expect(Math.abs(bar.y + bar.height - viewport.height)).toBeLessThan(1);
    const cameraY = (await cameraButton.boundingBox())!.y;
    await page.screenshot({ path: info.outputPath('footer.png'), scale: 'css' });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const last = (await page.locator('main a[href^="#/photo/"]').last().boundingBox())!;
    expect(last.y + last.height).toBeLessThanOrEqual(cameraY);
    await inset.evaluate((node) => node.remove());
    await expect(nav).toHaveCSS('padding-bottom', '0px');
    expect(Math.abs((await cameraButton.boundingBox())!.y - cameraY - 34)).toBeLessThan(1);
});

test.describe('installed app layout', () => {
    test.use({ hasTouch: true });
    test.beforeEach(async ({ page }) => {
        await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
        await enable(page, async () => ({ status: 200, data: answer }));
        await emulateSafeArea(page, 59, 34);
    });

    test('dialogs stay in the safe area, and photo actions and the editor clear the bars', async ({
        page,
    }) => {
        await expect(page.locator('header')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
        await settings(page);
        await page.getByText('この図鑑を削除').tap();
        const dialog = page.getByRole('dialog');
        const rect = (await dialog.boundingBox())!;
        const height = page.viewportSize()!.height;
        expect(Math.abs(rect.y - 59 - (height - 34 - rect.y - rect.height))).toBeLessThan(2);
        await page.getByText('キャンセル').tap();
        const picker = page.waitForEvent('filechooser');
        await camera(page).tap();
        const cancel = page.getByRole('button', { name: 'やめる' });
        await expect(cancel).toBeInViewport({ ratio: 1 });
        const cancelRect = (await cancel.boundingBox())!;
        expect(cancelRect.y + cancelRect.height).toBeLessThanOrEqual(height - 34);
        await page.getByText('同意して写真を選ぶ').tap();
        await (await picker).setFiles(photo);
        await expect(page.getByText(answer.description)).toBeVisible();
        await menu(page);
        const group = page.getByRole('group', { name: '写真の操作' });
        const bar = (await page.locator('nav').boundingBox())!;
        const header = (await page.locator('header').boundingBox())!;
        const box = (await group.boundingBox())!;
        expect(box.y).toBeGreaterThanOrEqual(header.height);
        expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
        expect(box.x + box.width).toBeLessThanOrEqual(header.width - 16);
        expect(await group.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
        await group.getByText('記録を編集').tap();
        await expect
            .poll(async () => (await page.locator('form label').first().boundingBox())!.y)
            .toBeGreaterThanOrEqual(header.height);
    });

    test('a crop and quiz answer become visible without manually scrolling', async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 568 });
        await upload(page, true);
        await expect(page.getByText(answer.description)).toBeVisible();
        const top = (await page.locator('header').boundingBox())!.height;
        const bottom = (await page.locator('nav button').boundingBox())!.y;
        const visible = async (locator: ReturnType<Page['locator']>) => {
            await expect
                .poll(async () => {
                    const r = await locator.boundingBox();
                    return !!r && r.y >= top && r.y + r.height <= bottom;
                })
                .toBe(true);
        };
        await chooseRegion(page);
        await page.getByLabel('写真の中で調べたいものを選ぶ').tap();
        await visible(page.getByText('この範囲を調べる'));
        await page.getByRole('button', { name: 'やめる', exact: true }).tap();
        await page.evaluate(() => (location.hash = '#/quiz'));
        await page.getByText('タップして答えを見る').tap();
        await visible(page.getByText(answer.name, { exact: true }));
        await visible(page.getByRole('button', { name: /読み上げる/ }));
    });
});

test('long names, pronunciation and tags stay inside the detail and quiz cards', async ({ page }) => {
    const long = { ...answer, name: 'A'.repeat(70), english: 'T'.repeat(70), tags: ['W'.repeat(30)] };
    await page.setViewportSize({ width: 320, height: 568 });
    await enable(page, async () => ({ status: 200, data: long }));
    await upload(page, true);
    await expect(page.getByRole('heading', { name: long.name })).toBeVisible();
    const checkText = async () => {
        const speech = page.getByRole('button', { name: /読み上げる/ });
        await expect(speech).toBeVisible();
        const rect = (await speech.boundingBox())!;
        expect(rect.x + rect.width).toBeLessThanOrEqual(320);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    };
    await checkText();
    await page.evaluate(() => (location.hash = '#/quiz'));
    await page.getByText('タップして答えを見る').click();
    await checkText();
    const article = page.locator('main article');
    expect(await article.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});

test('wider windows center the phone layout without changing the grid or quiz', async ({ page }) => {
    await enable(page, async () => ({ status: 200, data: answer }));
    const picker = page.waitForEvent('filechooser');
    await camera(page).click();
    await page.getByText('同意して写真を選ぶ').click();
    await (await picker).setFiles([photo, { ...photo, name: 'second.png' }, { ...photo, name: 'third.png' }]);
    const cards = page.locator('main a[href^="#/photo/"]');
    await expect(cards.filter({ hasText: answer.name })).toHaveCount(3);
    // Measure layout, independent of the hover animation on photo cards.
    const layout = () =>
        page.locator('header, main, nav, main a[href^="#/photo/"]').evaluateAll((nodes) =>
            nodes.map((el) => {
                const { x, width } = el.getBoundingClientRect();
                return { offset: x - innerWidth / 2, top: (el as HTMLElement).offsetTop, width };
            }),
        );
    await page.setViewportSize({ width: 440, height: 900 });
    const portrait = await layout();
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect.poll(layout).toEqual(portrait);
    expect((await cards.nth(2).boundingBox())!.y).toBeGreaterThan((await cards.first().boundingBox())!.y);
    await page.goto('/#/quiz');
    await page.getByText('タップして答えを見る').click();
    const title = page.getByText(answer.name, { exact: true });
    const font = await title.evaluate((el) => getComputedStyle(el).fontSize);
    await page.setViewportSize({ width: 440, height: 900 });
    await expect(title).toHaveCSS('font-size', font);
});

test('Gemini pronunciation sends only on agreement and replays offline in quiz and after reload', async ({
    page,
}) => {
    await page.addInitScript(() => {
        const original = window.fetch.bind(window);
        const state = ((window as any).audioCheck = { requests: [] as string[], plays: 0 });
        const start = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function (...args) {
            state.plays++;
            return start.apply(this, args);
        };
        window.fetch = async (input, init) => {
            if (input !== '/api/speech') return original(input, init);
            state.requests.push(String(init?.body));
            if (new Headers(init?.headers).get('X-LensClip-Speech') !== '1')
                return new Response(null, { status: 403 });
            if (state.requests.length === 1) return new Response(null, { status: 429 });
            // A short silent WAV exercises native decoding without using a device voice or external AI.
            const bytes = new Uint8Array(4844);
            const view = new DataView(bytes.buffer);
            bytes.set(new TextEncoder().encode('RIFF    WAVEfmt '));
            bytes.set(new TextEncoder().encode('data'), 36);
            for (const [offset, value] of [
                [4, 4836],
                [16, 16],
                [24, 24000],
                [28, 48000],
                [40, 4800],
            ])
                view.setUint32(offset, value, true);
            for (const [offset, value] of [
                [20, 1],
                [22, 1],
                [32, 2],
                [34, 16],
            ])
                view.setUint16(offset, value, true);
            return new Response(bytes, { headers: { 'Content-Type': 'audio/wav' } });
        };
    });
    await enable(page, async () => ({ status: 200, data: answer }));
    await upload(page, true);
    const play = page.getByRole('button', { name: 'sunflowerを読み上げる' });
    const state = () => page.evaluate(() => (window as any).audioCheck);
    await play.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('英語名だけ');
    await dialog.getByText('やめる').click();
    expect(await state()).toEqual({ requests: [], plays: 0 });
    await play.click();
    await dialog.getByText('同意して再生').click();
    await expect(page.getByText(/今は音声を作れません/)).toBeVisible();
    await play.click();
    await expect.poll(state).toEqual({ requests: ['sunflower', 'sunflower'], plays: 1 });
    await page.context().setOffline(true);
    await page.evaluate(() => (location.hash = '#/quiz'));
    await page.getByText('タップして答えを見る').click();
    await play.click();
    await expect.poll(state).toEqual({ requests: ['sunflower', 'sunflower'], plays: 2 });
    await page.context().setOffline(false);
    await page.reload();
    await page.getByText('タップして答えを見る').click();
    await play.click();
    await expect.poll(state).toEqual({ requests: [], plays: 1 });
    await settings(page);
    await page.getByText('この図鑑を削除').click();
    await page.getByRole('button', { name: '削除する' }).click();
    await expect(page.getByText('このブラウザの図鑑と設定を削除しました。')).toBeVisible();
    const count = await page.evaluate(
        () =>
            new Promise<number>((resolve, reject) => {
                const open = indexedDB.open('LensClip');
                open.onerror = reject;
                open.onsuccess = () => {
                    const db = open.result;
                    const query = db.transaction('voices').objectStore('voices').count();
                    query.onsuccess = () => resolve(query.result);
                    query.onerror = reject;
                    db.close();
                };
            }),
    );
    expect(count).toBe(0);
});

test('return to filtered results, add while filtered and follow a detail tag', async ({ page }) => {
    let seq = 0;
    await enable(page, async () => ({
        status: 200,
        data: { ...answer, name: ++seq === 1 ? 'たんぽぽ' : 'ひまわり' },
    }));
    await upload(page, true);
    await expect(page.getByRole('heading', { name: 'たんぽぽ' })).toBeVisible();
    await page.goto('/#/library');
    const query = page.getByLabel('図鑑を検索');
    await query.fill('たんぽぽ');
    await upload(page);
    await expect(page.getByRole('heading', { name: 'ひまわり' })).toBeVisible();
    await page.getByText('図鑑へ戻る').click();
    await expect(query).toHaveValue('たんぽぽ');
    await page.locator('main a[href^="#/photo/"]').click();
    await page.getByText('#なつ').click();
    await expect(query).toHaveValue('');
    await expect(page.getByText('#なつ')).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'カテゴリ' }).click();
    await expect(page.getByText('#なつ')).toHaveAttribute('aria-pressed', 'true');
    await page.getByText('条件をクリア').click();
    await expect(page.getByText('#なつ')).toHaveAttribute('aria-pressed', 'false');
});

test('one estimate is shown beside the name, with no selector or invented score for older records', async ({
    page,
}) => {
    let n = 0;
    await enable(page, async () => ({
        status: 200,
        data: ++n === 1 ? { ...answer, confidence: 0.826, alternatives: [] } : { ...answer, name: 'きく' },
    }));
    await upload(page, true);
    await expect(page.getByText('AIの確信度 83%')).toBeVisible();
    await expect(page.getByText('これかも？')).toHaveCount(0);
    await upload(page);
    await expect(page.getByRole('heading', { name: 'きく' })).toBeVisible();
    await expect(page.getByText(/AIの確信度|これかも？/)).toHaveCount(0);
});

test('compare alternatives locally and explicitly regenerate from a corrected name', async ({
    page,
}, info) => {
    const { box_2d, ...card } = answer;
    let calls = 0;
    await enable(page, async () => ({
        status: 200,
        data:
            ++calls === 1
                ? {
                      ...answer,
                      confidence: 0.78,
                      alternatives: [
                          {
                              ...card,
                              name: 'あさがお',
                              confidence: 0.15,
                              english: 'morning glory',
                              lookFor: ['つるが伸びるよ'],
                              caution: '口に入れないでください。',
                          },
                          { ...card, name: 'ひるがお', confidence: 0.07 },
                      ],
                  }
                : { ...answer, confidence: 0.9, english: 'violet', description: 'むらさきの花だよ。' },
    }));
    await upload(page, true);
    const selector = page.getByRole('region', { name: 'これかも？' });
    const options = selector.locator('button[aria-pressed]');
    const labels = [/ひまわり.*78%/, /あさがお.*15%/, /ひるがお.*7%/];
    await expect(options).toHaveText(labels);
    await expect(page.getByText('AIの確信度 78%')).toBeVisible();
    await expect(page.getByText('この名前にする')).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('confidence.png'), scale: 'css' });
    await options.nth(2).click();
    await expect(page.getByText('AIの確信度 7%')).toBeVisible();
    await options.first().click();
    await expect(page.getByText('この名前にする')).toHaveCount(0);
    await options.nth(1).click();
    await expect(page.getByText('AIの確信度 15%')).toBeVisible();
    await expect(page.getByText('この名前で図鑑に残しますか？')).toBeVisible();
    await expect(page.getByText('つるが伸びるよ')).toBeVisible();
    await expect(page.getByText('気をつけたいこと')).toBeVisible();
    await page.getByText('この名前にする').click();
    await expect(page.getByText('この名前にする')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'あさがお' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'あさがお' })).toBeVisible();
    await expect(page.getByText('AIの確信度 15%')).toBeVisible();
    await expect(options).toHaveText(labels);
    await expect(options.nth(1)).toHaveAttribute('aria-pressed', 'true');
    expect(calls).toBe(1);
    await edit(page);
    await page.getByLabel('名前', { exact: true }).fill('すみれ');
    await page.getByLabel('別のものに訂正する').check();
    await page.getByText('名前を保存して説明も更新').click();
    await expect(page.getByText('むらさきの花だよ。')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'すみれ' })).toBeVisible();
    await expect(page.getByText(/AIの確信度|これかも？/)).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).correction)).toBe('すみれ');
    expect(calls).toBe(2);
});

test('failures can be found despite filters and are excluded from the magazine', async ({ page }) => {
    await enable(page, async () => ({ status: 503, data: { code: 'offline' } }));
    await upload(page, true);
    await expect(page.getByText('AIは現在利用できません')).toBeVisible();
    await page.goto('/#/library');
    await page.getByLabel('図鑑を検索').fill('時計');
    await page.getByText(/確認が必要な写真 1件/).click();
    await expect(page.locator('main a[href^="#/photo/"]')).toHaveCount(1);
    await page.goto('/#/magazine');
    await expect(page.getByText(/調べ終わった写真が月ごとに/)).toBeVisible();
    await expect(page.getByText('印刷・PDF保存')).toHaveCount(0);
});
