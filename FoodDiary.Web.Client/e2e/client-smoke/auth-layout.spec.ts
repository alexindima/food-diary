import { expect, type Locator, type Page, test } from '@playwright/test';

import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';

const phone = { width: 390, height: 844 };
const narrow = { width: 320, height: 640 };
const widePhone = 450;
const tabletStart = 768;
const tablet = 820;
const desktop = 1440;
const address = 'reader@example.test';
const noContent = 204;
const primaryHeight = 48;
const codeLength = 6;

async function expectCardAsync(page: Page, body: Locator, style: 'modern' | 'classic'): Promise<void> {
    await expect(page.locator('html')).toHaveAttribute('data-ui-style', style);
    const banner = page.locator('.auth-banner');
    const widePadding = style === 'modern' ? '16px' : '20px';
    // The banner and form respond to the card's width, even on a wide phone.
    for (const [width, padding] of [
        [narrow.width, '12px'],
        [phone.width, '12px'],
        [widePhone, widePadding],
        [tabletStart, widePadding],
        [tablet, widePadding],
        [desktop, widePadding],
    ] as const) {
        await page.setViewportSize({ width, height: phone.height });
        await expect(body).toHaveCSS('padding', padding);
        await expect(banner).toHaveCSS('padding-left', padding);
        await expect(banner).toHaveCSS('padding-top', padding);
        const overflow = await page
            .locator('html, .auth-banner, .auth__content, .password-reset__body, form, button')
            .evaluateAll(elements =>
                elements.filter(element => element.scrollWidth > element.clientWidth + 1).map(element => element.tagName),
            );
        expect(overflow, `Horizontal overflow at ${width}px`).toEqual([]);
    }
}

async function expectSingleGapAsync(container: Locator, before: Locator, after: Locator): Promise<void> {
    const [first, second, gap] = await Promise.all([
        before.boundingBox(),
        after.boundingBox(),
        container.evaluate(element => Number.parseFloat(getComputedStyle(element).rowGap)),
    ]);
    if (first === null || second === null) {
        throw new Error('Both controls must be visible to measure the gap');
    }
    expect(second.y - first.y - first.height).toBeCloseTo(gap, 0);
}

test.use({ locale: 'ru', serviceWorkers: 'block', viewport: phone });

for (const style of ['modern', 'classic'] as const) {
    test.describe(`Auth layout in ${style}`, () => {
        test.beforeEach(async ({ page }) => {
            await installClientAuthApiAsync(page);
            await page.addInitScript(uiStyle => {
                localStorage.setItem('fd_language', 'ru');
                localStorage.setItem('fd_ui_style', uiStyle);
            }, style);
        });

        test('entry keeps one gap around actions, shows errors and fits all six code cells', async ({ page }) => {
            await page.route('**/api/v1/auth/email-code/request', async route => route.fulfill({ status: noContent }));
            await page.goto('/mobile/login');
            const body = page.locator('.auth__content');
            const email = body.locator('input#auth-login-email');
            const submit = body.getByTestId('email-code-entry').locator('button');
            await expect(body.getByTestId('telegram-login')).toBeVisible();
            await expectCardAsync(page, body, style);
            await page.setViewportSize(phone);
            await expect(submit).toHaveCSS('height', `${primaryHeight}px`);
            await expectSingleGapAsync(body.locator('form'), body.locator('fd-ui-input'), submit);
            await expectSingleGapAsync(body, body.locator('fd-auth-providers'), body.locator('.auth-legal'));
            await submit.click();
            await expect(email).toBeFocused();
            await expect(email).toHaveAttribute('aria-invalid', 'true');
            await expect(body.locator('#auth-login-email-error')).toBeVisible();
            await email.fill(address);
            await submit.click();
            await expect(body.locator('#auth-email-code')).toBeFocused();
            await page.setViewportSize(narrow);
            const cells = body.locator('.auth-code__digit');
            await expect(cells).toHaveCount(codeLength);
            await expect(cells.first()).toBeInViewport({ ratio: 1 });
            await expect(cells.last()).toBeInViewport({ ratio: 1 });
            await expect(body.locator('.auth-legal')).toBeInViewport({ ratio: 1 });
        });

        test('password recovery aligns the banner and collapses empty error rows', async ({ page }) => {
            await page.goto('/mobile/login');
            await page.locator('input#auth-login-email').fill(address);
            await page.getByTestId('password-entry').click();
            await page.getByRole('button', { name: 'Забыли пароль?' }).click();
            const request = page.locator('fd-auth-password-reset-form form');
            await expect(request.locator('input')).toHaveValue(address);
            await expectSingleGapAsync(request, request.locator('fd-ui-input'), request.getByRole('button', { name: 'Получить ссылку' }));

            await page.goto('/reset-password#userId=e6785a80-61a4-5114-a8db-66feada82a8f&token=layout-fixture');
            const reset = page.locator('form.password-reset__body');
            const card = page.locator('.password-reset__card .fd-ui-card');
            await expect(card).toHaveCSS('padding', '0px');
            await expect(card.locator('.fd-ui-card__content')).toHaveCSS('gap', '0px');
            await expectCardAsync(page, reset, style);
            await expectSingleGapAsync(reset, reset.locator('fd-ui-input').last(), reset.locator('button[type="submit"]'));
        });
    });
}
