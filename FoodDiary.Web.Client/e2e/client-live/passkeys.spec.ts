import { randomUUID } from 'node:crypto';

import { type APIRequestContext, type CDPSession, chromium, type Page, type Response } from '@playwright/test';

import type { AdminUserCreateHttpRequest } from '../../projects/fooddiary-admin/src/app/shared/api/sdk/generated/model/admin-user-create-http-request';
import { expect, test } from './owned-runtime';
import { HTTP_CREATED, HTTP_NO_CONTENT, HTTP_OK, wireRecord, wireString } from './wire-values';

const HTTP_UNAUTHORIZED = 401;
const PASSKEY_NAME = 'Browser and PWA';
const PASSKEYS = '/api/v1/auth/passkeys';
const browserHeaders = { 'X-Requested-With': 'XMLHttpRequest' };

async function prepareProfileAsync(api: APIRequestContext, email: string, password: string): Promise<void> {
    const login = await api.post('/api/v1/auth/login', { data: { email, password }, headers: browserHeaders });
    expect(login.status()).toBe(HTTP_OK);
    const privacy = await api.get('/api/v1/users/privacy');
    expect(privacy.status()).toBe(HTTP_OK);
    const noticeVersion = wireString(wireRecord(await privacy.json())['noticeVersion']);
    const consent = await api.put('/api/v1/users/privacy', {
        headers: browserHeaders,
        data: { purpose: 1, granted: true, noticeVersion },
    });
    expect(consent.status()).toBe(HTTP_NO_CONTENT);
}

async function addAuthenticatorAsync(page: Page): Promise<{ session: CDPSession; authenticatorId: string }> {
    const session = await page.context().newCDPSession(page);
    await session.send('WebAuthn.enable');
    const { authenticatorId } = await session.send('WebAuthn.addVirtualAuthenticator', {
        options: {
            protocol: 'ctap2',
            transport: 'internal',
            hasResidentKey: true,
            hasUserVerification: true,
            isUserVerified: true,
            automaticPresenceSimulation: true,
        },
    });
    return { session, authenticatorId };
}

async function openPasskeysAsync(page: Page): Promise<void> {
    await page.goto('/profile?section=security');
    const passkeys = page.locator('fd-user-manage-passkeys');
    await passkeys.getByTestId('passkey-overview').getByRole('button').click();
    await expect(passkeys.getByRole('button', { name: 'Add passkey', exact: true })).toBeVisible();
}

async function registerPasskeyAsync(browser: Page): Promise<void> {
    await openPasskeysAsync(browser);
    const add = browser.getByTestId('passkey-add').getByRole('button');
    const name = browser.getByLabel('Passkey name');
    await expect(name).toBeHidden();
    await add.click();
    await expect(name).toHaveValue(/\S/u);
    await browser.getByTestId('passkey-cancel').getByRole('button').click();
    await expect(name).toBeHidden();
    await add.click();
    await name.fill(PASSKEY_NAME);
    const saved = browser.waitForResponse(`**${PASSKEYS}/register/verify`);
    await browser.getByTestId('passkey-create').getByRole('button').click();
    const savedResponse = await saved;
    expect(savedResponse.status()).toBe(HTTP_NO_CONTENT);
    await checkOriginAsync(savedResponse);
    await expect(name).toBeHidden();
    await expect(browser.getByText(PASSKEY_NAME, { exact: true })).toBeVisible();
    await browser.getByTestId('security-back').getByRole('button').click();
    await expect(browser.getByTestId('passkey-overview')).toContainText('1');
    await expect(add).toBeHidden();
}

async function signOutAsync(page: Page, entry: 'email' | 'passkey'): Promise<void> {
    const logout = await page.request.post('/api/v1/auth/logout', { headers: browserHeaders });
    expect(logout.status()).toBe(HTTP_NO_CONTENT);
    await page.goto('/mobile/login');
    await expect(page.getByRole('button', { name: 'Sign in with a passkey' })).toBeVisible();
    if (entry === 'passkey') {
        await expect(page.getByTestId('email-login')).toBeVisible();
        await expect(page.locator('input#auth-login-email')).toBeHidden();
        return;
    }
    const email = page.getByLabel('Email', { exact: true });
    await expect(email).toBeVisible();
    await expect(email).not.toBeFocused();
    await expect(email).toHaveAttribute('autocomplete', 'username webauthn');
}

async function checkOriginAsync(response: Response): Promise<void> {
    expect(await response.request().headerValue('origin')).toBe(new URL(response.url()).origin);
    expect(await response.request().headerValue('x-requested-with')).toBe('XMLHttpRequest');
}

async function signInAsync(page: Page, userId: string, standalone: boolean): Promise<void> {
    expect(await page.evaluate(() => matchMedia('(display-mode: standalone)').matches)).toBe(standalone);
    const verified = page.waitForResponse(`**${PASSKEYS}/login/verify`);
    await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
    const response = await verified;
    expect(response.status()).toBe(HTTP_OK);
    await checkOriginAsync(response);
    const result = wireRecord(await response.json());
    expect(result['accessToken']).toBeUndefined();
    expect(result['refreshToken']).toBeUndefined();
    expect(wireRecord(result['user'])['id']).toBe(userId);
    expect(wireRecord(response.request().postDataJSON())['rememberMe']).toBe(true);
    expect(result['rememberMe']).toBe(true);
    if (!standalone) {
        const replay = await page.request.post(response.url(), {
            headers: { ...browserHeaders, origin: new URL(response.url()).origin },
            data: wireRecord(response.request().postDataJSON()),
        });
        expect(replay.status()).toBe(HTTP_UNAUTHORIZED);
    }
    await expect(page).toHaveURL(/\/dashboard/u);
    expect(await page.evaluate(() => localStorage.getItem('fd.auth.lastMethod'))).toBe('passkey');
    await page.reload();
    await expect(page.locator('fd-dashboard')).toBeVisible();
    const profile = await page.request.get('/api/v1/users/info');
    expect(profile.status()).toBe(HTTP_OK);
    expect(wireRecord(await profile.json())['id']).toBe(userId);
}

async function revokeAndVerifyAsync(app: Page): Promise<void> {
    await openPasskeysAsync(app);
    await expect(app.getByText(PASSKEY_NAME, { exact: true })).toBeVisible();
    await app.locator('fd-user-manage-passkeys').getByRole('button', { name: 'Remove' }).click();
    const removed = app.waitForResponse(
        response => new URL(response.url()).pathname.startsWith(`${PASSKEYS}/`) && response.request().method() === 'DELETE',
    );
    await app.getByRole('dialog', { name: 'Remove passkey?' }).getByRole('button', { name: 'Remove' }).click();
    const removal = await removed;
    expect(removal.status()).toBe(HTTP_NO_CONTENT);
    await expect(app.getByText(PASSKEY_NAME, { exact: true })).toHaveCount(0);
    await signOutAsync(app, 'passkey');
    const rejected = app.waitForResponse(`**${PASSKEYS}/login/verify`);
    await app.getByRole('button', { name: 'Sign in with a passkey' }).click();
    const rejection = await rejected;
    expect(rejection.status()).toBe(HTTP_UNAUTHORIZED);
    await app.getByTestId('email-login').locator('button').click();
    await expect(app.getByLabel('Email', { exact: true })).toBeVisible();
    await expect(app.getByLabel('Email', { exact: true })).toHaveAttribute('autocomplete', 'username webauthn');
    const anonymous = await app.request.get('/api/v1/users/info');
    expect(anonymous.status()).toBe(HTTP_UNAUTHORIZED);
}

test('a website passkey signs in from the browser and standalone app until revoked', async ({ request, owned }) => {
    // WebAuthn requires a domain as RP ID. Keep the owned proxy port and use its localhost alias.
    const proxy = new URL(owned.frontendUrl);
    proxy.hostname = 'localhost';
    const email = `passkey-${randomUUID()}@example.test`;
    const created = await request.post(`${owned.frontendUrl}/api/v1/admin/users`, {
        headers: owned.headers,
        data: {
            email,
            firstName: 'Owned',
            lastName: 'Passkey',
            language: 'en',
            roles: [],
            temporaryPassword: owned.credentials.password,
            generatePassword: false,
            isEmailConfirmed: true,
            sendCredentialsEmail: false,
            requirePasswordChange: false,
        } satisfies AdminUserCreateHttpRequest,
    });
    expect(created.status()).toBe(HTTP_CREATED);
    const userId = wireString(wireRecord(wireRecord(await created.json())['user'])['id']);
    // Full headless Chromium supports real standalone display mode without OS installation.
    const context = await chromium.launchPersistentContext('', {
        baseURL: proxy.origin,
        channel: 'chromium',
        args: [`--app=${proxy.origin}/assets/robots.txt`],
        locale: 'en-US',
        timezoneId: 'UTC',
        viewport: { width: 390, height: 844 },
    });
    try {
        const [app] = context.pages();
        if (app === undefined) {
            throw new Error('Missing standalone app window');
        }
        const browser = await context.newPage();
        await browser.setViewportSize({ width: 1280, height: 900 });
        await prepareProfileAsync(context.request, email, owned.credentials.password);
        const device = await addAuthenticatorAsync(browser);
        await registerPasskeyAsync(browser);
        await signOutAsync(browser, 'email');
        await signInAsync(browser, userId, false);

        // CDP authenticators are scoped to a page. Model the same synthetic key in the app.
        const { credentials } = await device.session.send('WebAuthn.getCredentials', { authenticatorId: device.authenticatorId });
        const [credential] = credentials;
        if (credentials.length !== 1 || credential?.isResidentCredential !== true || credential.rpId !== proxy.hostname) {
            throw new Error('Expected one discoverable passkey for the local website');
        }
        await browser.close();
        const appDevice = await addAuthenticatorAsync(app);
        await appDevice.session.send('WebAuthn.addCredential', { authenticatorId: appDevice.authenticatorId, credential });
        await signOutAsync(app, 'passkey');
        await signInAsync(app, userId, true);
        await revokeAndVerifyAsync(app);
    } finally {
        try {
            const login = await context.request.post('/api/v1/auth/login', {
                headers: browserHeaders,
                data: { email, password: owned.credentials.password },
            });
            expect(login.status()).toBe(HTTP_OK);
            expect(wireRecord(wireRecord(await login.json())['user'])['id']).toBe(userId);
            const deleted = await context.request.delete('/api/v1/users', { headers: browserHeaders });
            expect(deleted.status()).toBe(HTTP_NO_CONTENT);
        } finally {
            await context.close();
        }
    }
});
