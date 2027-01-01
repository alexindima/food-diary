import { expect, type Locator, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createOwnedProduct, createOwnedRecipe } from '../support/client-api-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const api = new OpenApiFixtures();
const day = '2026-11-05';
const gallery = '/assets/images/stubs/products/';
const granola = food({
    name: 'Гранола с орехами',
    brand: 'Без сахара',
    barcode: '4601234567800',
    image: 'granola-photo.webp',
    lastPortionAmount: 50,
    caloriesPerBase: 370,
    proteinsPerBase: 13,
    fatsPerBase: 9,
    carbsPerBase: 59,
});
const banana = food({
    name: 'Банан',
    brand: 'Без кожуры',
    barcode: '4601234567817',
    image: 'fruit.png',
    lastPortionAmount: 100,
    caloriesPerBase: 89,
    proteinsPerBase: 1.1,
    fatsPerBase: 0.3,
    carbsPerBase: 22.8,
});
const yogurt = food({
    name: 'Греческий йогурт',
    brand: 'Натуральный, 2%',
    barcode: '4601234567824',
    image: 'greek-yogurt-photo.webp',
    lastPortionAmount: 150,
    caloriesPerBase: 74,
    proteinsPerBase: 9,
    fatsPerBase: 2,
    carbsPerBase: 5,
});
const milk = {
    ...food({
        name: 'Молоко 2,5%',
        brand: 'Пастеризованное',
        barcode: '4601234567831',
        image: 'dairy.png',
        lastPortionAmount: 200,
        caloriesPerBase: 52,
        proteinsPerBase: 3,
        fatsPerBase: 2.5,
        carbsPerBase: 4.7,
    }),
    baseUnit: 'ML',
};
const foods = [granola, banana, yogurt, milk];
const recipe = { ...createOwnedRecipe(), name: 'Боул с лососем', imageUrl: `${gallery}salmon-bowl-photo.webp` };
const phone = { width: 390, height: 844 };
const viewports = [{ width: 1440, height: 960 }, phone, { width: 320, height: 740 }];

type Sample = {
    name: string;
    brand: string;
    barcode: string;
    image: string;
    lastPortionAmount: number;
    caloriesPerBase: number;
    proteinsPerBase: number;
    fatsPerBase: number;
    carbsPerBase: number;
};
function food({ image, ...sample }: Sample): Omit<Sample, 'image'> & { id: string; imageUrl: string } {
    return { ...createOwnedProduct(), ...sample, id: fixtureUuid(sample.barcode), imageUrl: gallery + image };
}

function result(data: object[]): { data: object[]; page: number; limit: number; totalItems: number; totalPages: number } {
    return { data, page: 1, limit: 10, totalItems: data.length, totalPages: data.length > 0 ? 1 : 0 };
}

async function installCameraAsync(page: Page, camera: boolean): Promise<void> {
    await page.addInitScript(withVideo => {
        if (!withVideo) {
            Reflect.deleteProperty(window, 'BarcodeDetector');
            return;
        }
        // A real MediaStream with controlled detector responses. No hardware permission is requested.
        async function detectAsync(): Promise<Array<{ format: string; rawValue: string }>> {
            await new Promise<number>(resolve => requestAnimationFrame(resolve));
            const code = document.documentElement.dataset['testCode'];
            return code === undefined ? [] : [{ format: 'ean_13', rawValue: code }];
        }
        Object.defineProperty(window, 'BarcodeDetector', {
            value: class {
                public readonly detect = detectAsync;
            },
        });
        async function getUserMediaAsync(): Promise<MediaStream> {
            const label = {
                x: 108,
                y: 70,
                width: 424,
                height: 220,
                barcodeX: 146,
                bars: 57,
                barcodeY: 97,
                barHeight: 124,
                maxWidth: 4,
                stride: 6,
                captionY: 262,
                refresh: 50,
            };
            const frame = document.createElement('canvas');
            frame.width = 640;
            frame.height = 360;
            const context = frame.getContext('2d');
            if (context === null) {
                throw new Error('Camera fixture requires a canvas');
            }
            const stream = frame.captureStream();
            const root = document.documentElement.dataset;
            root['starts'] = String(Number(root['starts'] ?? 0) + 1);
            const timer = setInterval(() => {
                if (!stream.active) {
                    clearInterval(timer);
                    root['cameraClosed'] = 'true';
                    return;
                }
                context.fillStyle = '#213c5d';
                context.fillRect(0, 0, frame.width, frame.height);
                context.fillStyle = '#fff';
                context.fillRect(label.x, label.y, label.width, label.height);
                context.fillStyle = '#172743';
                const code = root['testCode'] ?? '';
                let x = label.barcodeX;
                for (let index = 0; index < label.bars; index++) {
                    context.fillRect(x, label.barcodeY, 1 + (Number(code[index % code.length] ?? 0) % label.maxWidth), label.barHeight);
                    x += label.stride;
                }
                context.font = '24px monospace';
                context.textAlign = 'center';
                context.fillText(code.split('').join(' '), frame.width / 2, label.captionY);
            }, label.refresh);
            await new Promise<number>(resolve => requestAnimationFrame(resolve));
            return stream;
        }
        Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: getUserMediaAsync });
    }, camera);
}

async function prepareAsync(page: Page, camera = false): Promise<string[]> {
    const session = await installClientAuthApiAsync(
        page,
        userFixture({ language: 'ru', timeZoneId: 'UTC', uiStyle: 'modern', theme: 'light' }),
    );
    session.authenticated = true;
    await installCameraAsync(page, camera);
    const scanned: string[] = [];
    await page.route('**/api/v1/statistics/summary**', async route => {
        const nutrition = {
            dateFrom: `${day}T00:00:00Z`,
            dateTo: `${day}T23:59:59Z`,
            totalCalories: 0,
            totalProteins: 0,
            totalFats: 0,
            totalCarbs: 0,
            totalFiber: 0,
            averageProteins: 0,
            averageFats: 0,
            averageCarbs: 0,
            averageFiber: 0,
        };
        const goals = { date: day, calorieGoal: 2000, proteinGoal: 120, fatGoal: 70, carbGoal: 222, meals: [], waterByTimeMl: [] };
        await route.fulfill(
            jsonFixture(api, 'GET', route.request().url(), { days: [goals], nutrition: [nutrition], weight: [], waist: [] }),
        );
    });
    await page.route('**/api/v1/products/overview**', async route => {
        const overview = { allProducts: result([]), recentItems: foods, favoriteItems: [], favoriteTotalCount: 0 };
        await route.fulfill(jsonFixture(api, 'GET', route.request().url(), overview));
    });
    await page.route('**/api/v1/recipes/overview**', async route => {
        const overview = { allRecipes: result([recipe]), recentItems: [], favoriteItems: [], favoriteTotalCount: 0, mineTotalCount: 1 };
        await route.fulfill(jsonFixture(api, 'GET', route.request().url(), overview));
    });
    await page.route(/\/api\/v1\/recipes\?/u, async route =>
        route.fulfill(jsonFixture(api, 'GET', route.request().url(), result([recipe]))),
    );
    await page.route(/\/api\/v1\/products\?/u, async route => {
        const query = new URL(route.request().url()).searchParams;
        const barcode = query.get('Barcode') ?? query.get('barcode');
        if (barcode !== null) {
            scanned.push(barcode);
        }
        await route.fulfill(jsonFixture(api, 'GET', route.request().url(), result(foods.filter(item => item.barcode === barcode))));
    });
    await page.goto(`/meals/add?mealType=BREAKFAST&manual=1&dateFrom=${day}&dateTo=${day}&mealAt=${day}T08:30:00.000Z`);
    await expect(page.locator('fd-meal-picker .list .item')).toHaveCount(foods.length + 1);
    await page.evaluate(async () => document.fonts.ready);
    return scanned;
}

test('uses one camera stream and requires a confirmation between two different barcodes', async ({ page }, testInfo) => {
    await page.setViewportSize(phone);
    const scanned = await prepareAsync(page, true);
    const picker = page.locator('fd-meal-picker');
    await picker.getByRole('button', { name: 'Сканировать', exact: true }).click();
    const video = picker.locator('video');
    await expect(video).toBeVisible();
    const setBarcodeAsync = async (code: string): Promise<void> => {
        await page.evaluate(value => {
            document.documentElement.dataset['testCode'] = value;
        }, code);
    };
    await setBarcodeAsync(yogurt.barcode);
    const portion = picker.locator('fd-meal-picker-portion');
    await expect(portion).toContainText('111 ккал');
    await picker.getByRole('button', { name: 'Выбрать и продолжить' }).click();
    await expect(portion).toHaveCount(0);
    await expect(video).toHaveJSProperty('paused', false);
    await setBarcodeAsync(milk.barcode);
    await expect(portion).toContainText('104 ккал');
    await expect(video).toHaveJSProperty('paused', true);
    await expect(page.locator('html')).toHaveAttribute('data-starts', '1');
    await page.screenshot({ path: testInfo.outputPath('camera.png') });
    await picker.locator('fd-ui-checkbox').click();
    await picker.getByRole('button', { name: 'Выбрать и вернуться' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-camera-closed', 'true');
    await expect(picker.locator('.preview')).toContainText('215 ккал');
    expect(scanned).toEqual([yogurt.barcode, milk.barcode]);
});

async function scanAsync(picker: Locator, foodItem: typeof granola): Promise<void> {
    const field = picker.locator('fd-barcode-camera input');
    await field.fill(foodItem.barcode);
    await field.press('Enter');
    await expect(picker.locator('.match')).toContainText(foodItem.name);
}

for (const viewport of viewports) {
    test(`manual picker keeps portions and search across repeated scans at ${viewport.width}px`, async ({ page }, testInfo) => {
        await page.setViewportSize(viewport);
        const scanned = await prepareAsync(page);
        const picker = page.locator('fd-meal-picker');
        const summary = picker.locator('fd-meal-picker-summary');
        await picker.getByRole('button', { name: `Добавить ${granola.name}`, exact: true }).click();
        await picker.getByRole('button', { name: `Добавить ${banana.name}`, exact: true }).click();
        await expect(summary.locator('.balance strong')).toHaveText(/1\s?726/u);
        await expect(picker.locator('.picker')).toBeInViewport({ ratio: 0.99 });
        await page.screenshot({ path: testInfo.outputPath('list.png') });
        const search = picker.locator('.search input');
        await search.fill('Боул');
        await expect(picker.locator('.list .item')).toHaveCount(1);
        await picker.getByRole('button', { name: 'Сканировать', exact: true }).click();
        await scanAsync(picker, yogurt);
        await picker.getByRole('button', { name: 'Выбрать и продолжить' }).click();
        await scanAsync(picker, milk);
        await picker.getByRole('button', { name: 'Выбрать и продолжить' }).click();
        await scanAsync(picker, granola);
        await expect(picker.locator('fd-meal-picker-portion')).toContainText(/50 г.*100 г/u);
        await page.screenshot({ path: testInfo.outputPath('duplicate.png') });
        await picker.getByRole('button', { name: 'Добавить ещё', exact: true }).click();
        await picker.locator('.notice button').click();
        await picker.getByRole('button', { name: 'К списку' }).click();
        await expect(search).toHaveValue('Боул');
        await picker.getByRole('button', { name: `Добавить ${recipe.name}`, exact: true }).click();
        const preview = summary.locator('.preview');
        if (await preview.isVisible()) {
            await preview.click();
        }
        const selected = summary.locator('.item');
        await expect(selected).toHaveCount(foods.length + 1);
        await expect(summary.locator('.total')).toContainText('809');
        await selected.filter({ hasText: granola.name }).locator('.details').click();
        const editor = summary.locator('fd-meal-picker-portion');
        await editor.locator('input').fill('60');
        await expect(editor.locator('.values strong')).toHaveText('222 ккал');
        await editor.getByRole('button', { name: 'Применить' }).click();
        await expect(summary.locator('.total')).toContainText('846');
        await page.screenshot({ path: testInfo.outputPath('review.png') });
        await summary.getByRole('button', { name: 'Добавить в завтрак (5)' }).click();
        await expect(picker).toHaveCount(0);
        const rows = page.locator('fd-meal-items-list .meal-manage__manual-summary');
        await expect(rows).toHaveCount(foods.length + 1);
        await expect(rows.filter({ hasText: granola.name }).locator('.meal-item__amount')).toContainText('60 г');
        await expect(rows.last()).toContainText(recipe.name);
        expect(scanned).toEqual([yogurt.barcode, milk.barcode, granola.barcode]);
    });
}
