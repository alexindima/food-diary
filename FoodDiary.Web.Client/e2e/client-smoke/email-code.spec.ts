import { expect, type Locator, type Page, type Route, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { expectDialogInputFocusRingAsync } from '../support/dialog-assertions';
import { jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const address = 'reader@example.test';
const noContent = 204;
const codeLength = 6;

async function supportsPasskeysAsync(auth: Locator): Promise<boolean> {
    return auth.evaluate(
        () =>
            window.isSecureContext &&
            typeof PublicKeyCredential === 'function' &&
            typeof navigator.credentials === 'object' &&
            typeof navigator.credentials.create === 'function' &&
            typeof navigator.credentials.get === 'function',
    );
}

async function returnToOtherMethodsAsync(auth: Locator, language: 'ru' | 'en'): Promise<void> {
    const button = auth.getByTestId('auth-other-methods').locator('button');
    await expect(button).toHaveAccessibleName(language === 'ru' ? 'Другие способы входа' : 'Other ways to sign in');
    await button.click();
    await expect(auth.locator('input#auth-login-email')).toHaveValue(address);
    await expect(auth.locator('.auth[role="group"]')).toBeFocused();
    await expect(auth.getByTestId('passkey-login')).toBeVisible({ visible: await supportsPasskeysAsync(auth) });
}

async function openMobileDialogAsync(page: Page): Promise<Locator> {
    await page.setViewportSize({ width: 390, height: 844 });
    await installClientAuthApiAsync(page, userFixture({ email: address, language: 'ru' }));
    await page.route('**/api/v1/auth/facebook/configuration', async route =>
        route.fulfill(jsonFixture(contract, 'GET', route.request().url(), { enabled: true })),
    );
    await page.goto('/ru?auth=login');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeFocused();
    await expect(dialog.getByTestId('telegram-login').locator('button')).toHaveAccessibleName('Продолжить с Telegram');
    await expect(dialog.getByTestId('facebook-login').locator('button')).toHaveAccessibleName('Продолжить через Facebook');
    await expect(dialog.locator('fd-auth-providers iframe')).toHaveCount(0);
    return dialog;
}

async function expectProvidersAsync(dialog: Locator, quick: boolean): Promise<void> {
    const providers = dialog.locator('fd-auth-providers');
    // The development build omits Google when its client ID isn't configured.
    const google = providers.getByTestId('google-login').locator('button');
    const hasGoogle = await google.isVisible();
    if (hasGoogle) {
        await expect(google).toHaveAccessibleName('Продолжить через Google');
    }
    const passkey = providers.getByTestId('passkey-login').locator('button');
    const supported = await supportsPasskeysAsync(dialog);
    await expect(passkey).toHaveCount(supported ? 1 : 0);
    if (supported) {
        await expect(passkey).toHaveAccessibleName('Войти с ключом доступа');
    }
    await expect(providers.locator('.method__text')).toHaveText([
        ...(quick ? [/Последний способ входа\s*Войти с ключом доступа/u] : []),
        ...(hasGoogle ? ['Google'] : []),
        'Telegram',
        'Facebook',
        ...(quick ? ['Почта и код'] : supported ? ['Ключ доступа'] : []),
    ]);
}

async function expectGridAsync(dialog: Locator, quick: boolean): Promise<void> {
    const body = dialog.locator('.fd-ui-dialog__body');
    const fitsAsync = async (): Promise<boolean> =>
        body.evaluate((element, featured) => {
            const controls = Array.from(element.querySelectorAll('fd-auth-providers button'), button => button.getBoundingClientRect());
            const primary = featured ? controls.shift() : undefined;
            const [first, second, third, fourth] = controls;
            if (first === undefined || second === undefined || element.scrollWidth > element.clientWidth) {
                return false;
            }
            const spansRow = (rect: DOMRect): boolean => Math.abs(rect.left - first.left) <= 1 && Math.abs(rect.right - second.right) <= 1;
            const paired = (left: DOMRect, right: DOMRect): boolean =>
                left.top === right.top &&
                left.right < right.left &&
                left.height === right.height &&
                Math.abs(left.width - right.width) <= 1;
            if (primary !== undefined && (!spansRow(primary) || primary.bottom > first.top)) {
                return false;
            }
            const secondRowFits = (): boolean => {
                if (third === undefined) {
                    return true;
                }
                return (
                    third.top > first.bottom &&
                    third.height === first.height &&
                    (fourth === undefined ? spansRow(third) : paired(third, fourth))
                );
            };
            return paired(first, second) && secondRowFits();
        }, quick);
    await expect.poll(fitsAsync).toBe(true);
}

test('mobile login keeps email above compact two-column sign-in options', async ({ page }) => {
    const dialog = await openMobileDialogAsync(page);
    const email = dialog.locator('input#auth-login-email');
    await expect(email).toBeVisible();
    await expect(email).not.toBeFocused();
    await expect(dialog.getByRole('button')).toContainText(['Получить код', 'Войти с паролем', 'Telegram', 'Facebook']);
    await expectProvidersAsync(dialog, false);
    const checkFocusAsync = async (): Promise<void> => {
        await expect(email).not.toBeFocused();
        await email.click();
        await expect(email).toBeFocused();
        await expectGridAsync(dialog, false);
        await expectDialogInputFocusRingAsync(dialog);
        await page.keyboard.press('Tab');
        await expect(email).not.toBeFocused();
        await expect(dialog.locator('#auth-login-email-error')).toHaveCount(0);
    };
    await expectGridAsync(dialog, false);
    await page.setViewportSize({ width: 320, height: 568 });
    await expectGridAsync(dialog, false);
    await expect(dialog).toBeFocused();
    await checkFocusAsync();
    await page.setViewportSize({ width: 390, height: 844 });
    await checkFocusAsync();
});

test('returning from mail restores the same code step but never stores the typed digits', async ({ page }) => {
    const dialog = await openMobileDialogAsync(page);
    let sends = 0;
    await page.route('**/api/v1/auth/email-code/request', async route => {
        sends++;
        await route.fulfill({ status: noContent });
    });
    await dialog.locator('input#auth-login-email').fill(address);
    await dialog.getByTestId('email-code-entry').locator('button').click();
    const field = dialog.locator('input#auth-email-code');
    await field.fill('98765');
    const persisted = await page.evaluate(() => sessionStorage.getItem('fd.auth.pendingEmail'));
    expect(persisted).toBeTruthy();
    expect(Object.keys(JSON.parse(persisted ?? '{}') as Record<string, unknown>).sort()).toEqual([
        'address',
        'existingAccountOnly',
        'linking',
        'sentAt',
    ]);
    await page.reload();
    await expect(field).toBeVisible();
    await expect(field).toHaveValue('');
    await expect(dialog.locator('fd-auth-address')).toContainText(address);
    await expect(dialog.getByRole('button', { name: /Повторная отправка через/u })).toBeDisabled();
    expect(sends).toBe(1);
    await dialog.getByTestId('auth-change-email').locator('button').click();
    await page.reload();
    await expect(dialog.locator('input#auth-login-email')).toBeVisible();
    expect(sends).toBe(1);
});

test('recovery keeps the corrected email and can only sign in to an existing diary', async ({ page }) => {
    const dialog = await openMobileDialogAsync(page);
    const corrected = 'corrected@example.test';
    await dialog.getByTestId('password-entry').locator('button').click();
    await dialog.locator('input#auth-login-email').fill(address);
    await dialog.locator('input#current-password').fill('sample-value');
    const forgot = dialog.getByRole('button', { name: 'Забыли пароль?' });
    await forgot.click();
    await dialog.locator('fd-auth-password-reset-form input').fill(corrected);
    await dialog.getByRole('button', { name: 'Вернуться ко входу' }).click();
    await expect(dialog.locator('fd-auth-address')).toContainText(corrected);
    await expect(dialog.locator('input#current-password')).toHaveValue('');
    await forgot.click();
    await page.route('**/api/v1/auth/password-reset/request', async route => route.fulfill({ status: noContent }));
    await page.route('**/api/v1/auth/email-code/request', async route => {
        expect(route.request().postDataJSON()).toMatchObject({ email: corrected, existingAccountOnly: true });
        await route.fulfill({ status: noContent });
    });
    await dialog.getByRole('button', { name: 'Получить ссылку' }).click();
    await dialog.getByRole('button', { name: 'Войти по коду', exact: true }).click();
    await expect(dialog.locator('input#auth-email-code')).toBeVisible();
    await page.reload();
    await expect(dialog.getByText(/Если к этой почте привязан аккаунт/u)).toBeVisible();
    await page.route('**/api/v1/auth/email-code/login', async route => route.fulfill({ status: 400 }));
    const attempt = page.waitForRequest('**/api/v1/auth/email-code/login');
    await dialog.locator('input#auth-email-code').fill('123456');
    const request = await attempt;
    expect(request.postDataJSON()).toMatchObject({ email: corrected, existingAccountOnly: true });
});

test('a saved passkey is featured above the other methods with direct password and email alternatives', async ({ page }) => {
    await page.addInitScript(() => {
        localStorage.setItem('fd.auth.lastMethod', 'passkey');
    });
    const dialog = await openMobileDialogAsync(page);
    const email = dialog.locator('input#auth-login-email');
    if (!(await supportsPasskeysAsync(dialog))) {
        await expect(email).toBeVisible();
        await expectProvidersAsync(dialog, false);
        return;
    }
    await expectProvidersAsync(dialog, true);
    await expect(email).toBeHidden();
    await expectGridAsync(dialog, true);
    await page.setViewportSize({ width: 320, height: 568 });
    await expectGridAsync(dialog, true);
    await page.setViewportSize({ width: 1280, height: 900 });
    await expectGridAsync(dialog, true);
    const passwordLink = dialog.getByTestId('auth-other-methods').locator('button');
    await expect(passwordLink).toHaveAccessibleName('Войти с паролем');
    await passwordLink.click();
    await expect(dialog.locator('input[autocomplete="current-password"]')).toBeVisible();
    await expect(passwordLink).toHaveAccessibleName('Другие способы входа');
    await passwordLink.click();
    await expectProvidersAsync(dialog, true);
    const emailLink = dialog.getByTestId('email-login').locator('button');
    await expect(emailLink).toHaveAccessibleName('Войти по коду из письма');
    await emailLink.click();
    await expect(email).toBeFocused();
    await expectProvidersAsync(dialog, false);
    await expectGridAsync(dialog, false);
});

async function pasteCodeAsync(code: Locator): Promise<void> {
    await code.evaluate(input => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', '001 234');
        // Firefox drops clipboardData passed to the synthetic ClipboardEvent constructor.
        const paste = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(paste, 'clipboardData', { value: clipboardData });
        input.dispatchEvent(paste);
    });
}

async function completeLoginAsync(route: Route, session: Awaited<ReturnType<typeof installClientAuthApiAsync>>): Promise<void> {
    const request = route.request();
    session.authenticated = true;
    await route.fulfill(
        jsonFixture(contract, request.method(), request.url(), {
            sessionId: '00000000-0000-4000-8000-000000000002',
            roles: ['User'],
            user: session.user,
            rememberMe: true,
        }),
    );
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
            await completeLoginAsync(route, session);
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
        await expect(auth.getByRole('button', { name: standalone ? 'Продолжить' : 'Continue', exact: true })).toHaveCount(0);
        await expect(auth.getByTestId('email-code-retry')).toHaveCount(0);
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
        if (standalone) {
            await code.pressSequentially('00123');
            await expect(code).toHaveValue('00123');
            expect(logins).toBe(0);
            await code.press('4');
        } else {
            await pasteCodeAsync(code);
        }
        // The dashboard host appears before the authenticated diary has loaded.
        const diary = page.locator('fd-dashboard .dashboard__grid');
        await expect(diary).toBeVisible();
        await page.reload();
        await expect(diary).toBeVisible();
        expect(sends).toBe(1);
        expect(logins).toBe(1);
        expect(errors).toEqual([]);
        expect(session.unexpectedRequests).toEqual([]);
    });
}

test('a complete code submits once and a network failure allows a deliberate retry without retyping', async ({ page }) => {
    const session = await installClientAuthApiAsync(page, userFixture({ email: address }));
    await page.route('**/api/v1/auth/email-code/request', async route => route.fulfill({ status: noContent }));
    let release!: () => void;
    const pending = new Promise<void>(resolve => {
        release = resolve;
    });
    let attempts = 0;
    await page.route('**/api/v1/auth/email-code/login', async route => {
        attempts++;
        expect(route.request().postDataJSON()).toEqual({ email: address, code: '001234', rememberMe: true });
        if (attempts === 1) {
            await pending;
            await route.abort('failed');
            return;
        }
        await completeLoginAsync(route, session);
    });
    await page.goto('/?auth=login');
    const auth = page.locator('fd-auth');
    await auth.locator('input#auth-login-email').fill(address);
    await auth.getByTestId('email-code-entry').click();
    const code = auth.locator('input[autocomplete="one-time-code"]');
    try {
        await code.fill('001234');
        await expect.poll(() => attempts).toBe(1);
        await expect(auth.locator('fd-auth-email-code-form form')).toHaveAttribute('aria-busy', 'true');
        await page.keyboard.press('Enter');
    } finally {
        release();
    }
    const retry = auth.getByTestId('email-code-retry');
    await expect(retry).toBeVisible();
    await expect(auth.getByRole('alert')).toContainText('We couldn’t check your code');
    await expect(code).toHaveValue('001234');
    await expect(code).not.toHaveAttribute('aria-invalid', 'true');
    expect(attempts).toBe(1);
    await retry.click();
    await expect(page.locator('fd-dashboard')).toBeVisible();
    expect(attempts).toBe(2);
    expect(session.unexpectedRequests).toEqual([]);
});

test('password sign-in uses the chosen address and never requests an email code', async ({ page }, testInfo) => {
    const session = await installClientAuthApiAsync(page, userFixture({ email: address, hasPassword: true }));
    const password = 'SyntheticPassword123!';
    let logins = 0;
    await page.route('**/api/v1/auth/login', async route => {
        logins++;
        const request = route.request();
        expect(request.postDataJSON()).toMatchObject({ email: address, password, rememberMe: true });
        await completeLoginAsync(route, session);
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
    await field.fill(password);
    await returnToOtherMethodsAsync(dialog, 'en');
    await dialog.getByTestId('password-entry').click();
    await expect(field).toHaveValue('');
    await dialog.getByRole('button', { name: 'Forgot password?' }).press('Enter');
    await expect(dialog.getByLabel('Email', { exact: true })).toHaveValue(address);
    await dialog.getByRole('button', { name: 'Back to login' }).click();
    await field.fill(password);
    await field.press('Enter');
    await expect(page.locator('fd-dashboard')).toBeVisible();
    expect(logins).toBe(1);
    expect(session.unexpectedRequests).toEqual([]);
});
