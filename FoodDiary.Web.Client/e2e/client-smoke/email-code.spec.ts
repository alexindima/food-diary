import { expect, type Locator, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const address = 'reader@example.test';
const noContent = 204;
const codeLength = 6;
const focusRingWidth = 3;

async function returnToOtherMethodsAsync(auth: Locator, language: 'ru' | 'en'): Promise<void> {
    const button = auth.getByTestId('auth-other-methods').locator('button');
    await expect(button).toHaveAccessibleName(language === 'ru' ? 'Другие способы входа' : 'Other ways to sign in');
    await button.click();
    await expect(auth.locator('input#auth-login-email')).toHaveValue(address);
    await expect(auth.locator('.auth[role="group"]')).toBeFocused();
    await expect(auth.getByTestId('passkey-login')).toBeVisible();
}

test('mobile dialog keeps email first and provider buttons aligned despite a saved passkey preference', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
        localStorage.setItem('fd.auth.lastMethod', 'passkey');
    });
    await installClientAuthApiAsync(page, userFixture({ email: address, language: 'ru' }));
    await page.route('**/api/v1/auth/facebook/configuration', async route =>
        route.fulfill(jsonFixture(contract, 'GET', route.request().url(), { enabled: true })),
    );
    await page.goto('/ru?auth=login');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeFocused();
    const body = dialog.locator('.fd-ui-dialog__body');
    const email = dialog.locator('input#auth-login-email');
    await expect(email).toBeVisible();
    await expect(email).not.toBeFocused();
    await expect(dialog.getByRole('button')).toContainText([
        'Получить код',
        'Войти с паролем',
        'Войти с ключом доступа',
        'Продолжить через Facebook',
        'Продолжить с Telegram',
    ]);
    await expect(dialog.locator('fd-auth-providers iframe')).toHaveCount(0);
    const fitsAsync = async (): Promise<boolean> =>
        body.evaluate(element => {
            const sizes = Array.from(element.querySelectorAll('fd-auth-providers button'), button => {
                const { x, width, height } = button.getBoundingClientRect();
                return `${x}:${width}:${height}`;
            });
            return element.scrollWidth <= element.clientWidth && new Set(sizes).size === 1;
        });
    const checkFocusAsync = async (): Promise<void> => {
        await expect(email).not.toBeFocused();
        await email.click();
        await expect(email).toBeFocused();
        await expect.poll(fitsAsync).toBe(true);
        // Focus shadows do not contribute to scrollWidth. Check both edges of the scrollport.
        const focusClearance = await dialog.locator('.fd-ui-input__control-wrap:focus-within').evaluate(control => {
            const scrollport = control.closest('.fd-ui-dialog__body');
            if (scrollport === null) {
                throw new Error('Expected the focused email field inside the dialog body');
            }
            const left = scrollport.getBoundingClientRect().left + scrollport.clientLeft;
            const bounds = control.getBoundingClientRect();
            return Math.min(bounds.left - left, left + scrollport.clientWidth - bounds.right);
        });
        expect(focusClearance).toBeGreaterThanOrEqual(focusRingWidth);
        await page.keyboard.press('Tab');
        await expect(email).not.toBeFocused();
        await expect(dialog.locator('#auth-login-email-error')).toHaveCount(0);
    };
    await expect.poll(fitsAsync).toBe(true);
    await page.setViewportSize({ width: 320, height: 568 });
    await expect.poll(fitsAsync).toBe(true);
    await expect(dialog).toBeFocused();
    await checkFocusAsync();
    await page.setViewportSize({ width: 390, height: 844 });
    await checkFocusAsync();
});

async function pasteCodeAsync(code: Locator): Promise<void> {
    await code.evaluate(input => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', '001 234');
        input.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
    });
    await expect(code).toHaveValue('001234');
}

for (const standalone of [false, true]) {
    const language = standalone ? 'ru' : 'en';
    const surface = standalone ? 'standalone PWA registration' : 'website login';
    test(`email code completes ${surface} and restores the session`, async ({ page }, testInfo) => {
        const errors: Error[] = [];
        page.on('pageerror', error => errors.push(error));
        if (standalone) {
            await page.setViewportSize({ width: 390, height: 844 });
            await page.addInitScript(() => {
                Object.defineProperty(navigator, 'standalone', { value: true });
                localStorage.setItem('fd_language', 'ru');
            });
        }
        const session = await installClientAuthApiAsync(page, userFixture({ email: address, language, hasPassword: !standalone }));
        let sends = 0;
        let logins = 0;
        await page.route('**/api/v1/auth/email-code/request', async route => {
            sends++;
            const request = route.request();
            expect(request.postDataJSON()).toEqual({ email: address, language });
            contract.assertResponse(request.method(), request.url(), noContent, undefined);
            await route.fulfill({ status: noContent });
        });
        await page.route('**/api/v1/auth/email-code/login', async route => {
            logins++;
            const request = route.request();
            expect(request.postDataJSON()).toEqual({ email: address, code: '001234', rememberMe: true });
            session.authenticated = true;
            await route.fulfill(
                jsonFixture(contract, request.method(), request.url(), {
                    sessionId: '00000000-0000-4000-8000-000000000002',
                    roles: ['User'],
                    user: session.user,
                    rememberMe: true,
                }),
            );
        });
        await page.goto(standalone ? '/mobile/login' : '/?auth=login');
        const auth = page.locator('fd-auth');
        const email = auth.locator('input#auth-login-email');
        await expect(email).toBeVisible();
        await expect(email).not.toBeFocused();
        await expect(auth.getByRole('tab')).toHaveCount(0);
        await expect(auth.getByRole('checkbox')).toHaveCount(0);
        await expect(auth.locator('input[type="password"]')).toBeHidden();
        const prefix = standalone ? '/ru' : '';
        await expect(auth.locator(`a[href="${prefix}/privacy-policy"]`)).toBeVisible();
        await expect(auth.locator(`a[href="${prefix}/terms-of-service"]`)).toBeVisible();
        const entry = page.getByTestId('email-code-entry').locator('button');
        await expect(entry).toHaveAccessibleName(standalone ? 'Получить код' : 'Send code');
        await expect(entry).toBeInViewport({ ratio: 1 });
        await page.screenshot({ path: testInfo.outputPath('email-entry.png'), animations: 'disabled' });
        await email.fill(address);
        await page.screenshot({ path: testInfo.outputPath('email-request.png'), animations: 'disabled' });
        await email.press('Enter');
        const code = auth.locator('input[autocomplete="one-time-code"]');
        await expect(code).toBeFocused();
        await expect(code).toHaveAttribute('inputmode', 'numeric');
        await expect(auth.locator('.auth-code__digit:visible')).toHaveCount(codeLength);
        await expect(auth).toContainText(address);
        await expect(auth.getByRole('checkbox')).toHaveCount(0);
        await page.screenshot({ path: testInfo.outputPath('email-verify.png'), animations: 'disabled' });
        await returnToOtherMethodsAsync(auth, language);
        await entry.click();
        await expect(code).toBeFocused();
        await auth.getByTestId('password-entry').click();
        await expect(auth.locator('input[autocomplete="current-password"]')).toBeVisible();
        await expect(auth).toContainText(address);
        await auth.getByTestId('email-code-entry').click();
        await expect(code).toBeFocused();
        await pasteCodeAsync(code);
        await code.press('Enter');
        await expect(page.locator('fd-dashboard')).toBeVisible();
        await page.reload();
        await expect(page.locator('fd-dashboard')).toBeVisible();
        expect(sends).toBe(1);
        expect(logins).toBe(1);
        expect(errors).toEqual([]);
        expect(session.unexpectedRequests).toEqual([]);
    });
}

test('password sign-in uses the chosen address and never requests an email code', async ({ page }, testInfo) => {
    const session = await installClientAuthApiAsync(page, userFixture({ email: address, hasPassword: true }));
    const password = 'SyntheticPassword123!';
    let logins = 0;
    await page.route('**/api/v1/auth/login', async route => {
        logins++;
        const request = route.request();
        expect(request.postDataJSON()).toMatchObject({ email: address, password, rememberMe: true });
        session.authenticated = true;
        await route.fulfill(
            jsonFixture(contract, request.method(), request.url(), {
                sessionId: '00000000-0000-4000-8000-000000000002',
                roles: ['User'],
                user: session.user,
                rememberMe: true,
            }),
        );
    });
    await page.goto('/?auth=register');
    const dialog = page.getByRole('dialog');
    const email = dialog.locator('input#auth-login-email');
    await email.fill('first@example.test');
    await dialog.getByTestId('password-entry').click();
    const field = dialog.locator('input[autocomplete="current-password"]');
    await expect(field).toHaveAttribute('type', 'password');
    await dialog.getByRole('button', { name: 'Show password' }).click();
    await expect(field).toHaveAttribute('type', 'text');
    await dialog.getByRole('button', { name: 'Hide password' }).click();
    await expect(field).toHaveAttribute('type', 'password');
    await field.fill('discard-this-draft');
    await dialog.getByTestId('auth-change-email').click();
    await expect(email).toHaveValue('first@example.test');
    await expect(email).toBeFocused();
    await email.fill(address);
    await dialog.getByTestId('password-entry').click();
    await expect(field).toHaveValue('');
    await expect(dialog).toContainText(address);
    await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('password-entry.png'), animations: 'disabled' });
    await returnToOtherMethodsAsync(dialog, 'en');
    await dialog.getByTestId('password-entry').click();
    await dialog.getByRole('button', { name: 'Forgot password?' }).click();
    await expect(dialog.getByLabel('Email', { exact: true })).toHaveValue(address);
    await dialog.getByRole('button', { name: 'Back to login' }).click();
    await field.fill(password);
    await field.press('Enter');
    await expect(page.locator('fd-dashboard')).toBeVisible();
    expect(logins).toBe(1);
    expect(session.unexpectedRequests).toEqual([]);
});
