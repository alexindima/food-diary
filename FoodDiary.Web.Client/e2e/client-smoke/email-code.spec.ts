import { expect, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const address = 'reader@example.test';
const noContent = 204;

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
        const login = page.locator('fd-auth-login-form form');
        await expect(login).toBeVisible();
        await expect(login.getByRole('checkbox')).toHaveCount(0);
        if (standalone) {
            await page.getByRole('tab', { name: 'Регистрация' }).click();
        }
        const entry = page.getByTestId('email-code-entry').locator('button');
        await expect(entry).toHaveAccessibleName(standalone ? 'Регистрация по коду из письма' : 'Sign in with an email code');
        await expect(entry).toBeInViewport({ ratio: 1 });
        await page.screenshot({ path: testInfo.outputPath('email-entry.png'), animations: 'disabled' });
        await page.locator('fd-auth input[type="email"]').fill(address);
        await entry.press('Enter');
        const form = page.locator('fd-auth-email-code-form');
        await expect(form.locator('#auth-code-email')).toHaveValue(address);
        await expect(form.locator('.auth__terms a')).toHaveAttribute('href', standalone ? '/ru/privacy-policy' : '/privacy-policy');
        await expect(form.locator('input[type="password"]')).toHaveCount(0);
        await form.locator('.auth__terms').getByRole('checkbox').press('Space');
        await page.screenshot({ path: testInfo.outputPath('email-request.png'), animations: 'disabled' });
        await form.locator('button[type="submit"]').click();
        const code = form.locator('input[autocomplete="one-time-code"]');
        await expect(code).toBeFocused();
        await expect(form.getByRole('status')).toContainText(address);
        await expect(form.getByRole('checkbox')).toHaveCount(0);
        await page.screenshot({ path: testInfo.outputPath('email-verify.png'), animations: 'disabled' });
        await code.evaluate(input => {
            const clipboardData = new DataTransfer();
            clipboardData.setData('text/plain', '001 234');
            input.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
        });
        await expect(code).toHaveValue('001234');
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
