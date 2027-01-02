import { expect, type Locator, type Page, test } from '@playwright/test';

import type { AdminAiUsageSummary } from '../../projects/fooddiary-admin/src/app/features/admin-ai-usage/models/admin-ai-usage.data';
import type { AdminDashboardOverviewHttpResponse } from '../../projects/fooddiary-admin/src/app/shared/api/sdk/generated/model/admin-dashboard-overview-http-response';
import type { AdminFeatureHttpResponse } from '../../projects/fooddiary-admin/src/app/shared/api/sdk/generated/model/admin-feature-http-response';
import { inspectPage } from '../../quality/modern-web-guidance/browser.mjs';

const DAY_MS = 86_400_000;
const HTTP_UNAUTHORIZED = 401;
const GUIDANCE_MOBILE_WIDTH = 390;
const GUIDANCE_DESKTOP_WIDTH = 1440;
const USERS_TABLET_WIDTH = 820;
const USERS_SIDEBAR_BREAKPOINT = 768;
const GUIDANCE_TIMEOUT_MS = 120_000;
const FEEDBACK_TOKEN = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const MAIL_MESSAGES = '**/api/v1/admin/mail-inbox/messages';
const UNREAD_SUMMARY = `${MAIL_MESSAGES}/unread-summary**`;

test.beforeEach(async ({ page }) => {
    await page.route(UNREAD_SUMMARY, async route => route.fulfill(jsonResponse({ totalUnread: 0, commonUnread: 0, byMailbox: {} })));
});

test('feature rollout keeps tester membership separate from account roles', async ({ page }) => {
    const id = '00000000-0000-4000-8000-000000000104';
    const endpoint = '**/api/v1/admin/users';
    const writes: unknown[] = [];
    let isTester = false;
    await authenticateAdminAsync(page, 'ru');
    await page.route(`${endpoint}/**`, async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        if (path.endsWith('/tester')) {
            if (request.method() === 'PUT') {
                const body: unknown = request.postDataJSON();
                writes.push(body);
                expect(body).toEqual({ isTester: !isTester });
                isTester = !isTester;
            }
            await route.fulfill(jsonResponse({ isTester }));
            return;
        }
        expect(request.method()).toBe('GET');
        if (path.endsWith(id)) {
            await route.fulfill(
                jsonResponse({
                    id,
                    email: 'tester@example.test',
                    isActive: true,
                    isEmailConfirmed: true,
                    createdOnUtc: '2026-01-01T00:00:00Z',
                    roles: ['User'],
                }),
            );
            return;
        }
        if (path.endsWith('/diary-feedback')) {
            await route.fulfill(jsonResponse({ status: 'queued' }));
            return;
        }
        if (path.endsWith('/premium-grant')) {
            await route.fulfill(jsonResponse({ endsAtUtc: null, reason: null }));
            return;
        }
        await route.fulfill(
            jsonResponse(path.endsWith('/role-audit') ? [] : { data: [], page: 1, limit: 3, totalItems: 0, totalPages: 0 }),
        );
    });
    await page.route('**/api/v1/admin/features', async route => route.fulfill(jsonResponse([])));
    await page.goto(`/users/${id}`);
    const toggle = page.getByRole('switch', { name: 'Тестировщик' });
    await expect(toggle).not.toBeChecked();
    await toggle.press('Space');
    await expect(toggle).toBeChecked();
    await page.reload();
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    expect(writes).toEqual([{ isTester: true }, { isTester: false }]);
    await page.getByRole('main').getByRole('link', { name: 'Новые функции' }).click();
    await expect(page.getByText('Новых функций пока нет')).toBeVisible();
});

for (const { locale, width, heading, saveLabel, readyLabel, modeLabel, modes } of [
    {
        locale: 'ru',
        width: GUIDANCE_MOBILE_WIDTH,
        heading: 'Новые функции',
        saveLabel: 'Сохранить',
        readyLabel: 'Готов к удалению',
        modeLabel: 'Режим доступа',
        modes: [
            ['Testers', 'Только тестировщики', 'Доступ только у тестировщиков'],
            ['Everyone', 'Для всех', 'Доступ у всех, кто вошёл'],
            ['Off', 'Выключено', 'Доступ закрыт для всех'],
        ],
    },
    {
        locale: 'en',
        width: GUIDANCE_DESKTOP_WIDTH,
        heading: 'New features',
        saveLabel: 'Save',
        readyLabel: 'Ready for removal',
        modeLabel: 'Access mode',
        modes: [
            ['Testers', 'Testers only', 'Only testers have access'],
            ['Everyone', 'Everyone', 'All signed-in users have access'],
            ['Off', 'Off', 'No one has access'],
        ],
    },
] as const) {
    test(`feature rollout updates the saved audience and clears the cleanup label in ${locale}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await authenticateAdminAsync(page, locale);
        let mode = 'Off';
        const feature = (): Required<AdminFeatureHttpResponse> => ({
            key: 'example',
            nameEn: 'Test feature',
            nameRu: 'Тестовая функция',
            descriptionEn: 'Feature description',
            descriptionRu: 'Описание функции',
            mode,
            readyForRemoval: mode === 'Everyone',
        });
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/api/v1/admin/features', async route => route.fulfill(jsonResponse([feature()])));
        await page.route('**/api/v1/admin/features/example', async route => {
            expect(route.request().method()).toBe('PUT');
            mode = (route.request().postDataJSON() as { mode: string }).mode;
            await route.fulfill(jsonResponse(feature()));
        });
        await page.goto('/features');
        await expect(page.getByRole('heading', { name: heading })).toBeVisible();
        await expect(page.getByRole('heading', { name: locale === 'ru' ? feature().nameRu : feature().nameEn })).toBeVisible();
        await expect(page.getByText(locale === 'ru' ? feature().descriptionRu : feature().descriptionEn)).toBeVisible();
        const save = page.getByRole('button', { name: saveLabel, exact: true });
        const ready = page.getByText(readyLabel, { exact: true });
        const select = page.getByRole('button', { name: modeLabel });
        await expect(save).toBeDisabled();
        for (const [value, label, status] of modes) {
            await select.click();
            await page.getByRole('option', { name: label, exact: true }).click();
            await expect(save).toBeEnabled();
            await save.click();
            await expect(save).toBeDisabled();
            await expect(page.getByText(status, { exact: true })).toBeVisible();
            expect(mode).toBe(value);
            if (value === 'Everyone') {
                await page.reload();
                await expect(ready).toBeVisible();
                await expect(page.getByText(status, { exact: true })).toBeVisible();
                expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
            } else {
                await expect(ready).toHaveCount(0);
            }
        }
        expect(errors).toEqual([]);
    });
}

test('shows unread mail on Accounts and clears both badges after reading the last message', async ({ page }) => {
    const message = {
        id: '00000000-0000-4000-8000-000000000107',
        subject: 'New inbox message',
        fromAddress: 'sender@example.test',
        toRecipients: ['admin@fooddiary.club'],
        receivedAtUtc: '2026-12-06T22:05:00Z',
        isTrustedRelay: false,
        category: 'general',
        status: 'received',
    };
    let readAtUtc: string | null = null;
    await authenticateAdminAsync(page, 'en');
    await mockAdminApiAsync(page);
    await page.route(UNREAD_SUMMARY, async route => {
        const count = readAtUtc === null ? 1 : 0;
        await route.fulfill(jsonResponse({ totalUnread: count, commonUnread: count, byMailbox: { 'admin@fooddiary.club': count } }));
    });
    await page.route(`${MAIL_MESSAGES}/page**`, async route =>
        route.fulfill(jsonResponse({ items: [{ ...message, readAtUtc }], totalItems: 1 })),
    );
    await page.route(`${MAIL_MESSAGES}/${message.id}`, async route => route.fulfill(jsonResponse({ ...message, readAtUtc })));
    await page.route(`${MAIL_MESSAGES}/${message.id}/read`, async route => {
        expect(route.request().method()).toBe('POST');
        readAtUtc = '2026-12-06T22:06:00Z';
        await route.fulfill({ status: 204 });
    });

    await page.goto('/users');
    const mail = page.locator('fd-ui-sidebar a[href="/mail-inbox"]');
    const sidebarBadge = mail.locator('.fd-ui-sidebar__badge');
    const inboxBadge = page.locator('fd-ui-tabs a[href="/mail-inbox"] fd-ui-status-badge');
    await expect(sidebarBadge).toBeVisible();
    await expect(sidebarBadge).toHaveText('1');
    await mail.click();
    await expect(inboxBadge).toHaveText('1');
    await page.getByRole('row').getByText(message.subject, { exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(inboxBadge).toHaveCount(0);
    await expect(sidebarBadge).toHaveCount(0);
    expect(readAtUtc).not.toBeNull();
});

for (const [language, width, replyLabel, bodyLabel, sendLabel, queuedLabel] of [
    ['en', GUIDANCE_DESKTOP_WIDTH, 'Reply', 'Your reply', 'Send', 'Reply queued for sending.'],
    ['ru', GUIDANCE_MOBILE_WIDTH, 'Ответить', 'Ваш ответ', 'Отправить', 'Ответ добавлен в очередь на отправку.'],
] as const) {
    test(`sends an inbox reply with a focused editor in ${language} at ${width}px`, async ({ page }) => {
        const id = '00000000-0000-4000-8000-000000000106';
        const message = {
            id,
            subject: 'Diary feedback',
            fromAddress: 'sender@example.test',
            toRecipients: ['feedback@fooddiary.club'],
            readAtUtc: '2026-12-06T22:05:00Z',
            receivedAtUtc: '2026-12-06T22:05:00Z',
            isTrustedRelay: false,
            category: 'general',
            status: 'received',
        };
        let replies = 0;
        await page.setViewportSize({ width, height: 850 });
        await authenticateAdminAsync(page, language);
        await page.route(`${MAIL_MESSAGES}/**`, async route => {
            const pathname = new URL(route.request().url()).pathname;
            if (pathname.endsWith('/reply')) {
                expect(route.request().postDataJSON()).toEqual({ textBody: 'Thanks!', submissionId: expect.any(String) });
                replies++;
                await route.fulfill({ status: 204 });
            } else if (pathname.endsWith('/page')) {
                await route.fulfill(jsonResponse({ items: [message], totalItems: 1, readCount: 1, unreadCount: 0 }));
            } else if (pathname.endsWith(id)) {
                await route.fulfill(
                    jsonResponse({
                        ...message,
                        textBody: 'The diary is working well.',
                        replyAddress: { fromAddress: 'feedback@fooddiary.club', toAddress: 'reply@example.test' },
                    }),
                );
            } else {
                await route.fallback();
            }
        });

        await page.goto('/feedback');
        await page.getByRole('row').filter({ hasText: message.subject }).click();
        const dialog = page.getByRole('dialog');
        const reply = dialog.getByRole('button', { name: replyLabel, exact: true });
        await reply.press('Enter');
        const body = dialog.getByRole('textbox', { name: `${bodyLabel} *`, exact: true });
        await expect(body).toBeFocused();
        await expect(dialog.getByText('reply@example.test')).toBeVisible();
        await body.fill('Thanks!');
        await dialog.getByRole('button', { name: sendLabel, exact: true }).click();
        await expect(dialog.getByRole('status')).toHaveText(queuedLabel);
        await expect(reply).toBeFocused();
        await expect(dialog.locator('a[href*="outgoing-emails"]')).toHaveAttribute('href', `/outgoing-emails?correlationId=${id}`);
        expect(replies).toBe(1);
    });
}

test('reviews a localized diary feedback email and disables the action after confirmation and reload', async ({ page }) => {
    const userId = '00000000-0000-4000-8000-000000000105';
    const recipient = 'feedback-qa@example.com';
    const subject = 'Как вам было начать вести дневник в FoodDiary?';
    const text = 'Как вам было вести дневник питания в FoodDiary в первые дни?';
    const token = FEEDBACK_TOKEN;
    let confirmations = 0;
    await authenticateAdminAsync(page, 'en');
    await page.route('**/api/v1/admin/users/**', async route => {
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith('/diary-feedback')) {
            if (route.request().method() === 'POST') {
                expect(route.request().postDataJSON()).toEqual({ confirmationToken: token });
                confirmations++;
                await route.fulfill({ status: 204 });
                return;
            }
            await route.fulfill(
                jsonResponse(
                    confirmations > 0
                        ? { status: 'queued' }
                        : {
                              status: 'ready',
                              recipient,
                              language: 'ru',
                              subject,
                              htmlBody: `<p>${text}</p>`,
                              textBody: text,
                              confirmationToken: token,
                          },
                ),
            );
            return;
        }
        if (path.endsWith('/tester')) {
            await route.fulfill(jsonResponse({ isTester: false }));
            return;
        }
        if (path.endsWith(userId)) {
            await route.fulfill(
                jsonResponse({
                    id: userId,
                    email: recipient,
                    isActive: true,
                    isEmailConfirmed: true,
                    language: 'ru',
                    createdOnUtc: '2026-01-01T00:00:00Z',
                    roles: ['User'],
                }),
            );
            return;
        }
        await route.fulfill(
            jsonResponse(path.endsWith('/role-audit') ? [] : { data: [], page: 1, limit: 3, totalItems: 0, totalPages: 0 }),
        );
    });

    await page.goto(`/users/${userId}`);
    const open = page.getByRole('button', { name: 'Request diary feedback' });
    await open.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(subject)).toBeVisible();
    await expect(dialog.locator('p[lang="ru"]')).toHaveText(text);
    await expect(dialog.getByText(recipient)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(open).toBeFocused();
    expect(confirmations).toBe(0);

    await open.click();
    await dialog.getByRole('button', { name: 'Confirm and send' }).click();
    await expect(dialog.getByRole('status')).toHaveText('Feedback email queued');
    expect(confirmations).toBe(1);
    await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
    const requested = page.getByRole('button', { name: 'Feedback requested' });
    await expect(requested).toBeDisabled();
    await expect(requested.locator('fd-ui-icon')).toHaveText('check');

    await page.reload();
    await expect(requested).toBeDisabled();
    await expect(requested.locator('fd-ui-icon')).toBeVisible();
    expect(confirmations).toBe(1);
});

test.describe('admin guidance accessibility', () => {
    for (const width of [GUIDANCE_MOBILE_WIDTH, GUIDANCE_DESKTOP_WIDTH]) {
        test(`keeps admin content accessible with visible keyboard focus at ${width}px`, async ({ page }, testInfo) => {
            test.setTimeout(GUIDANCE_TIMEOUT_MS);
            await page.setViewportSize({ width, height: 900 });
            await page.emulateMedia({ forcedColors: width === GUIDANCE_DESKTOP_WIDTH ? 'active' : 'none' });
            await authenticateAdminAsync(page);
            await mockAdminApiAsync(page);
            for (const path of ['/', '/users', '/ai-usage', '/email-templates']) {
                await page.goto(path);
                await page.locator('html[data-app-ready] main h1').waitFor();
                for (const check of [
                    'browser:axe',
                    'browser:skip-link',
                    'browser:page-structure',
                    'browser:narrow-reflow',
                    'browser:focus-visible',
                ]) {
                    const result = await inspectPage(page, check, { kind: 'public', locale: 'en' });
                    await testInfo.attach(`${path === '/' ? 'dashboard' : path.replaceAll('/', '-')}-${check.slice('browser:'.length)}`, {
                        body: JSON.stringify(result, null, 2),
                        contentType: 'application/json',
                    });
                    expect(result.observations, `${path}: ${check} executes assertions`).toBeGreaterThan(0);
                    expect(result.findings, `${path}: ${check}`).toEqual([]);
                }
            }
        });
    }
});

test.describe('admin sign-in', () => {
    test('shows confirmation in the admin app after a one-use code is rejected', async ({ page }) => {
        let exchanges = 0;
        await page.route('**/api/v1/auth/admin-sso/exchange', async route => {
            exchanges++;
            await route.fulfill({ status: 403, json: { code: 'Authentication.InvalidBrowserRequest' } });
        });

        await page.goto('/users?page=2#code=rejected-code');

        await expect(page.getByRole('heading', { name: 'Sign in to FoodDiary Admin' })).toBeVisible();
        await expect(page).toHaveURL(/\/sign-in\?returnUrl=%2Fusers%3Fpage%3D2&confirm=1$/);
        expect(exchanges).toBe(1);
    });
    test('tries diary SSO after cookie restoration and confirms on the admin origin', async ({ page, baseURL }) => {
        const account = '00000000-0000-4000-8000-000000000003';
        let attempts = 0;
        await mockAdminApiAsync(page, { ...createUsersPage(), page: 2, totalPages: 2, totalItems: 21 });
        await page.route('**/api/v1/auth/session', async route => route.fulfill({ status: HTTP_UNAUTHORIZED, json: {} }));
        await page.route('http://localhost:4200/auth/confirm-admin**', async route => {
            attempts++;
            expect(new URL(route.request().url()).searchParams.get('adminReturnUrl')).toBe('/users?page=2');
            const destination = new URL('/sign-in', baseURL);
            destination.searchParams.set('returnUrl', '/users?page=2');
            destination.searchParams.set('confirm', '1');
            destination.hash = new URLSearchParams({ account }).toString();
            await route.fulfill({ status: 302, headers: { Location: destination.href } });
        });
        await page.route('**/api/v1/auth/admin-sso/login', async route => {
            expect(route.request().postDataJSON()).toEqual({
                email: 'admin@example.com',
                password: 'Password123!',
                expectedUserId: account,
            });
            expect(route.request().headers()['x-fooddiary-client']).toBe('admin');
            await route.fulfill(
                jsonResponse({
                    sessionId: '00000000-0000-4000-8000-000000000002',
                    roles: ['Admin'],
                    user: { id: account, language: 'ru' },
                }),
            );
        });
        await page.goto(`/users?page=2#account=${account}`);

        await expect(page.getByRole('heading', { name: 'Sign in to FoodDiary Admin' })).toBeVisible();
        await page.getByLabel('Email').fill('admin@example.com');
        await page.getByLabel('Password').fill('Password123!');
        await page.getByRole('button', { name: 'Login', exact: true }).click();
        await expect(page.getByRole('table').getByText('admin@example.com', { exact: true })).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Аккаунты', exact: true })).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
        await expect(page).toHaveURL(/\/users\?page=2$/);
        expect(attempts).toBe(1);
    });
});

test.describe('admin localization', () => {
    test.use({ locale: 'en-US', timezoneId: 'Asia/Tbilisi' });

    test('uses the restored account language for navigation and the UTC registration date', async ({ page }) => {
        await authenticateAdminAsync(page, 'ru');
        await mockAdminApiAsync(page, createUsersPage('2026-12-02T21:19:09Z', '2026-12-02T21:19:09Z'));

        await page.goto('/');
        await expect(page.getByRole('heading', { name: 'Обзор', exact: true })).toBeVisible();
        await page.getByRole('link', { name: 'Аккаунты', exact: true }).click();
        await expect(page.getByRole('textbox', { name: 'Поиск пользователей' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Создать пользователя' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Статус аккаунта: Активные', exact: true })).toBeVisible();
        await expect(page.getByRole('columnheader', { name: 'Регистрация' })).toBeVisible();
        const row = page.getByRole('row').filter({ hasText: 'admin@example.com' });
        await expect(row.getByRole('cell', { name: /^2 дек\./u })).toHaveCount(2);
        await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
        await page.reload();
        await expect(page.getByRole('heading', { name: 'Аккаунты', exact: true })).toBeVisible();
    });

    test('localizes login history while keeping UTC timestamps and API filter values', async ({ page }) => {
        await authenticateAdminAsync(page, 'ru');
        const endpoint = '**/api/v1/admin/users/login-events**';
        const event = {
            id: '00000000-0000-4000-8000-000000000001',
            userId: '00000000-0000-4000-8000-000000000003',
            userEmail: 'admin@example.com',
            loggedInAtUtc: '2026-12-02T21:19:09Z',
            authProvider: 'password',
            deviceType: 'Desktop',
            browserName: 'Opera',
            browserVersion: '141',
            operatingSystem: 'Other',
            maskedIpAddress: '192.0.2.0',
        };
        await page.route(endpoint, async route => {
            const filtered = new URL(route.request().url()).searchParams.get('provider') === 'password';
            await route.fulfill(
                jsonResponse({ data: filtered ? [] : [event], page: 1, limit: 20, totalItems: filtered ? 0 : 1, totalPages: 1 }),
            );
        });

        await page.goto('/users/login-activity');
        await expect(page.getByRole('textbox', { name: 'Поиск по истории входов' })).toBeVisible();
        await expect(page.getByRole('heading', { name: 'События входа' })).toBeVisible();
        await expect(page.getByText('Успешные входы с маскированными IP-адресами и данными устройства.')).toBeVisible();
        await expect(page.getByText('Всего входов: 1')).toBeVisible();
        const table = page.getByRole('table', { name: 'История входов пользователей' });
        await expect(table.getByRole('columnheader')).toHaveText([
            /Время входа/u,
            /Пользователь/u,
            /Способ входа/u,
            /Устройство/u,
            'Браузер',
            'ОС',
            'IP',
        ]);
        const row = table.getByRole('row').filter({ hasText: event.userEmail });
        await expect(row.getByRole('cell')).toHaveText([
            /^\s*2 дек\..*21:19:09/u,
            event.userEmail,
            'Пароль',
            'Компьютер',
            'Opera 141',
            'Другое',
            event.maskedIpAddress,
        ]);

        await page.getByRole('textbox', { name: 'Способ входа' }).fill('password');
        const pendingRequest = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/login-events'));
        await page.getByRole('button', { name: 'Применить' }).click();
        const request = await pendingRequest;
        expect(new URL(request.url()).searchParams.get('provider')).toBe('password');
        await expect(page.getByText('Всего входов: 0')).toBeVisible();
        await expect(table.getByText('Входы не найдены.')).toBeVisible();
    });
});

test('sorts report rows and restores each table’s column layout independently', async ({ page }) => {
    await authenticateAdminAsync(page, 'en');
    await page.route('**/api/v1/admin/ai-usage/summary**', async route => {
        const rows = [
            { key: 'Vision', inputTokens: 9, outputTokens: 1, totalTokens: 10 },
            { key: 'Text', inputTokens: 23, outputTokens: 2, totalTokens: 25 },
        ];
        const data: AdminAiUsageSummary = {
            inputTokens: 32,
            outputTokens: 3,
            totalTokens: 35,
            byDay: [],
            byOperation: rows,
            byModel: rows,
            byUser: [],
        };
        await route.fulfill(jsonResponse(data));
    });

    await page.goto('/ai-usage');
    const operations = page.getByRole('table', { name: 'Usage by operation' });
    const models = page.getByRole('table', { name: 'Usage by model' });
    await operations.getByRole('button', { name: 'Total tokens', exact: true }).press('Enter');
    await expect(operations.locator('tbody tr').first()).toContainText('Text');
    await expect(models.locator('tbody tr').first()).toContainText('Vision');
    await operations.getByRole('button', { name: 'Configure columns' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText('Output tokens', { exact: true }).click();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(operations.getByRole('columnheader', { name: 'Output' })).toHaveCount(0);
    await expect(operations.locator('tbody tr').first().getByRole('cell')).toHaveText(['Text', '23', '25']);

    await page.reload();
    await expect(operations.getByRole('columnheader', { name: 'Total' })).toHaveAttribute('aria-sort', 'descending');
    await expect(operations.locator('tbody tr').first().getByRole('cell')).toHaveText(['Text', '23', '25']);
    await expect(models.getByRole('columnheader', { name: 'Output' })).toBeVisible();
});

test('resets the server page when sorting impersonation sessions and keeps the filters', async ({ page }) => {
    await authenticateAdminAsync(page, 'en');
    const endpoint = '**/api/v1/admin/users/impersonation-sessions**';
    await page.route(endpoint, async route => {
        const params = new URL(route.request().url()).searchParams;
        await route.fulfill(jsonResponse({ data: [], page: Number(params.get('page')), limit: 20, totalItems: 21, totalPages: 2 }));
    });
    await page.goto('/users/impersonation-sessions?page=2&search=example');
    const target = page.getByRole('table').getByRole('button', { name: 'Target user', exact: true });
    const sorted = page.waitForRequest(request => {
        const url = new URL(request.url());
        return url.pathname.endsWith('/impersonation-sessions') && url.searchParams.get('sort') === 'target-asc';
    });
    await target.click();
    const request = await sorted;
    expect(Object.fromEntries(new URL(request.url()).searchParams)).toMatchObject({
        search: 'example',
        sort: 'target-asc',
        page: '1',
    });
    await expect(page.getByRole('columnheader', { name: 'Target user' })).toHaveAttribute('aria-sort', 'ascending');
});

test('sorts Login Activity on the server and keeps the previous Accounts layout', async ({ page }) => {
    await authenticateAdminAsync(page, 'en');
    await mockAdminApiAsync(page);
    await page.addInitScript(() => {
        const key = 'fooddiary-admin.accounts.table.v1.00000000-0000-4000-8000-000000000003';
        if (window.localStorage.getItem(key) === null) {
            window.localStorage.setItem(
                key,
                JSON.stringify({
                    columns: [
                        { id: 'registered', visible: true },
                        { id: 'roles', visible: false },
                    ],
                    sort: 'registered-asc',
                }),
            );
        }
    });
    await page.route('**/api/v1/admin/users/login-events?**', async route =>
        route.fulfill(jsonResponse({ data: [], page: 1, limit: 20, totalItems: 21, totalPages: 2 })),
    );

    await page.goto('/users/login-activity?page=2&provider=google&search=example');
    const table = page.getByRole('table');
    await expect(table.getByRole('columnheader', { name: 'Logged in', exact: true })).toHaveAttribute('aria-sort', 'descending');
    const sorted = page.waitForRequest(request => {
        const url = new URL(request.url());
        return url.pathname.endsWith('/login-events') && url.searchParams.get('sort') === 'email-asc';
    });
    await table.getByRole('button', { name: 'User', exact: true }).press('Enter');
    const sortedRequest = await sorted;
    expect(Object.fromEntries(new URL(sortedRequest.url()).searchParams)).toMatchObject({
        page: '1',
        provider: 'google',
        search: 'example',
        sort: 'email-asc',
    });

    await page.getByRole('button', { name: 'Configure columns' }).click();
    const dialog = page.getByRole('dialog', { name: 'Login activity table columns' });
    await dialog.getByText('Browser', { exact: true }).click();
    await dialog.getByRole('button', { name: 'Move User up' }).click();
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(table.getByRole('columnheader', { name: 'Browser' })).toHaveCount(0);
    await page.goto('/users/login-activity');
    await expect(table.getByRole('columnheader').first()).toHaveAttribute('aria-sort', 'ascending');
    await expect(table.getByRole('columnheader', { name: 'Browser' })).toHaveCount(0);

    await page.goto('/users?loginSort=email-asc');
    await expect(table.getByRole('columnheader').first()).toHaveAttribute('aria-sort', 'ascending');
    await expect(table.getByRole('columnheader').first()).toContainText('Registered');
    await expect(table.getByRole('columnheader', { name: 'Roles' })).toHaveCount(0);
});

test.describe('admin localization in a Russian browser', () => {
    test.use({ locale: 'ru-RU' });

    test('uses the browser language when signing in, then applies the account language', async ({ page }) => {
        await authenticateAdminAsync(page, 'en');
        await mockAdminApiAsync(page);

        await page.goto('/sign-in?confirm=1');
        await expect(page.getByRole('heading', { name: 'Вход в админку FoodDiary' })).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('lang', 'ru');

        await page.goto('/');
        await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    });
});

test.describe('admin smoke', () => {
    for (const session of ['empty', 'expired'] as const) {
        test(`opens from dashboard SSO on the first attempt with an ${session} session`, async ({ page }) => {
            const freshSession = '00000000-0000-4000-8000-000000000002';
            if (session === 'expired') {
                await page.addInitScript(
                    token => {
                        localStorage.setItem('authToken', token);
                    },
                    createJwt({ role: 'Admin', exp: 1 }),
                );
            }
            await mockAdminApiAsync(page);
            let exchanges = 0;
            let dashboardRequests = 0;
            page.on('request', request => {
                if (request.url().includes('/admin/dashboard/overview')) {
                    dashboardRequests++;
                    expect(request.headers()['authorization']).toBeUndefined();
                    expect(request.headers()['x-fooddiary-session']).toBe(freshSession);
                }
            });
            await page.route('**/api/v1/auth/admin-sso/exchange', async route => {
                exchanges++;
                expect(route.request().postDataJSON()).toEqual({ code: 'dashboard-code' });
                expect(dashboardRequests).toBe(0);
                await route.fulfill(jsonResponse({ sessionId: freshSession, roles: ['Admin'] }));
            });

            await page.goto('/#code=dashboard-code');

            await expect(page.getByText('Total accounts', { exact: true })).toBeVisible();
            await expect(page.getByRole('heading', { name: 'Access denied' })).toHaveCount(0);
            expect(exchanges).toBe(1);
            await page.getByRole('link', { name: 'Accounts', exact: true }).click();
            await expect(page.getByText('Accounts found: 1')).toBeVisible();
            expect(exchanges).toBe(1);
        });
    }

    test('renders admin pages for authenticated admin with mocked api', async ({ page }) => {
        const consoleErrors: string[] = [];
        page.on('pageerror', error => consoleErrors.push(error.message));
        page.on('console', message => {
            if (message.type() === 'error') {
                consoleErrors.push(message.text());
            }
        });
        await authenticateAdminAsync(page);
        await mockAdminApiAsync(page);

        await page.goto('/');

        await expect(page.getByText('Total accounts', { exact: true })).toBeVisible();
        await expect(page.getByText('42', { exact: true })).toBeVisible();
        await expect(page.getByRole('heading', { name: 'AI tokens', exact: true })).toBeVisible();
        await expect(page.getByText('Successful payments', { exact: true })).toBeVisible();

        const refreshed = page.waitForResponse(response => response.url().includes('/admin/dashboard/overview?'));
        await page.getByRole('button', { name: 'Refresh', exact: true }).click();
        const response = await refreshed;
        expect(response.ok()).toBe(true);
        await expect(page.getByText('Total accounts', { exact: true })).toBeVisible();

        await page.getByRole('link', { name: 'Accounts', exact: true }).click();
        await expect(page).toHaveURL(/\/users\?period=month$/);
        await expect(page.getByRole('textbox', { name: 'Search users' })).toBeVisible();
        await expect(page.getByText('Accounts found: 1')).toBeVisible();

        await page.getByRole('link', { name: 'AI usage', exact: true }).click();
        await expect(page).toHaveURL(/\/ai-usage\?period=month$/);
        await expect(
            page.getByRole('table', { name: 'Usage by operation' }).getByRole('columnheader', { name: 'Total tokens' }),
        ).toBeVisible();
        await expect(page.getByText('12,345', { exact: true })).toBeVisible();

        await page.getByRole('link', { name: 'Email templates' }).click();
        await expect(page).toHaveURL(/\/email-templates$/);
        await expect(page.getByRole('button', { name: 'Create template' })).toBeVisible();
        await expect(page.getByText('Verify your email')).toBeVisible();
        expect(consoleErrors).toEqual([]);
    });
});

test('sorts Accounts from page one and restores the table preferences for each administrator', async ({ page }) => {
    const first = '00000000-0000-4000-8000-000000000003';
    const second = '00000000-0000-4000-8000-000000000004';
    let accountId = first;
    await page.route('**/api/v1/auth/session', async route =>
        route.fulfill(
            jsonResponse({
                sessionId: '00000000-0000-4000-8000-000000000002',
                roles: ['Admin'],
                user: { id: accountId, language: 'en' },
            }),
        ),
    );
    await page.route('**/api/v1/admin/users?**', async route => {
        const params = new URL(route.request().url()).searchParams;
        await route.fulfill(jsonResponse({ ...createUsersPage(), page: Number(params.get('page')), totalItems: 21, totalPages: 2 }));
    });
    const table = page.getByRole('table');
    const headers = table.getByRole('columnheader');
    const configuredHeaders = [/Account/u, /Premium access/u, /Last sign-in/u, /Registered/u, /Last active/u];
    const openColumns = page.getByRole('button', { name: 'Configure columns' });
    const dialog = page.getByRole('dialog', { name: 'Account table columns' });

    await page.goto('/users?page=2');
    await expect(table.getByRole('columnheader', { name: 'Registered' })).toHaveAttribute('aria-sort', 'descending');
    const pendingSortedPage = page.waitForRequest(request => new URL(request.url()).searchParams.get('sort') === 'email-asc');
    await table.getByRole('button', { name: 'Account', exact: true }).click();
    const sortedPage = await pendingSortedPage;
    expect(new URL(sortedPage.url()).searchParams.get('page')).toBe('1');
    await expect(table.getByRole('columnheader', { name: 'Account', exact: true })).toHaveAttribute('aria-sort', 'ascending');

    await openColumns.click();
    await dialog.getByText('Roles', { exact: true }).click();
    await expect(dialog.getByRole('checkbox', { name: 'Roles', exact: true })).not.toBeChecked();
    await dialog.getByRole('button', { name: 'Move Registered up' }).click();
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(headers).toHaveText(configuredHeaders);

    await page.goto('/users');
    await expect(table.getByRole('columnheader', { name: 'Account', exact: true })).toHaveAttribute('aria-sort', 'ascending');
    await expect(headers).toHaveText(configuredHeaders);

    accountId = second;
    await page.goto('/users');
    await expect(table.getByRole('columnheader', { name: 'Roles' })).toBeVisible();
    await expect(table.getByRole('columnheader', { name: 'Registered' })).toHaveAttribute('aria-sort', 'descending');
    await table.getByRole('button', { name: 'Last sign-in' }).click();
    await expect(table.getByRole('columnheader', { name: 'Last sign-in' })).toHaveAttribute('aria-sort', 'descending');

    accountId = first;
    await page.goto('/users');
    await expect(table.getByRole('columnheader', { name: 'Account', exact: true })).toHaveAttribute('aria-sort', 'ascending');
    await expect(table.getByRole('columnheader', { name: 'Roles' })).toHaveCount(0);
});

test.describe('shared Admin reporting period', () => {
    test.use({ locale: 'en-US', timezoneId: 'Asia/Tbilisi' });

    test('shares reporting periods across pages and leaves mail independent', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-12-06T22:05:00Z'));
        await authenticateAdminAsync(page, 'en');
        await mockAdminApiAsync(page);
        await page.route(`${MAIL_MESSAGES}/page**`, async route =>
            route.fulfill(jsonResponse({ data: [], page: 1, limit: 20, totalItems: 0, totalPages: 1 })),
        );
        const navigation = page.getByRole('navigation', { name: 'FoodDiary' });
        const dashboard = navigation.getByRole('link', { name: 'Dashboard', exact: true });
        const accounts = navigation.getByRole('link', { name: 'Accounts', exact: true });
        const dashboardPeriod = page.getByRole('button', { name: 'Period', exact: true });
        const accountsPeriod = page.getByRole('button', { name: 'Registration period', exact: true });

        await page.goto('/?period=30d');
        await dashboardPeriod.click();
        await page.getByRole('option', { name: 'This month', exact: true }).click();
        await expect(page.getByRole('link', { name: 'Open accounts' })).toHaveAttribute('href', '/users?period=month');
        const pendingAccounts = page.waitForRequest(request => new URL(request.url()).pathname === '/api/v1/admin/users');
        await accounts.click();
        const accountsRequest = await pendingAccounts;
        const accountsParams = new URL(accountsRequest.url()).searchParams;
        expect(accountsParams.get('from')).toBe('2026-12-01');
        expect(accountsParams.get('to')).toBe('2026-12-06');
        await expect(accountsPeriod).toHaveText(/This month/u);
        await expect(accounts).toHaveClass(/\bis-active\b/u);

        await accountsPeriod.click();
        await page.getByRole('option', { name: 'Last 7 days', exact: true }).click();
        await expect(page).toHaveURL(/\/users\?period=7d$/u);

        await navigation.getByRole('link', { name: 'Mail', exact: true }).click();
        const mailPeriod = page.getByRole('button', { name: 'Reporting period', exact: true });
        await expect(mailPeriod).toHaveText(/All time/u);
        await mailPeriod.click();
        await page.getByRole('option', { name: 'Today', exact: true }).click();
        await expect(page).toHaveURL(/\/mail-inbox\?period=today$/u);

        const pendingOverview = page.waitForRequest(request => new URL(request.url()).pathname === '/api/v1/admin/dashboard/overview');
        await dashboard.click();
        const overviewRequest = await pendingOverview;
        const overviewParams = new URL(overviewRequest.url()).searchParams;
        expect(overviewParams.get('from')).toBe('2026-11-30');
        expect(overviewParams.get('to')).toBe('2026-12-06');
        await expect(dashboardPeriod).toHaveText(/Last 7 days/u);
        await expect(dashboard).toHaveClass(/\bis-active\b/u);

        await page.reload();
        await expect(dashboardPeriod).toHaveText(/Last 7 days/u);
    });
});

async function checkUserFiltersLayoutAsync(toolbar: Locator): Promise<void> {
    const card = toolbar.locator('.fd-ui-card');
    const insets: number[] = [];
    // Switching the sidebar must preserve the theme's fluid inset.
    for (const width of [USERS_SIDEBAR_BREAKPOINT - 1, USERS_SIDEBAR_BREAKPOINT, USERS_SIDEBAR_BREAKPOINT + 1]) {
        await toolbar.page().setViewportSize({ width, height: 850 });
        insets.push(await card.evaluate(element => Number.parseFloat(getComputedStyle(element).paddingLeft)));
    }
    expect(Math.max(...insets) - Math.min(...insets)).toBeLessThan(1);
    const search = toolbar.locator('fd-ui-input');
    const period = toolbar.locator('fd-admin-period');
    await toolbar.page().setViewportSize({ width: GUIDANCE_DESKTOP_WIDTH, height: 850 });
    const top = (element: Element): number => element.getBoundingClientRect().top;
    expect(await period.evaluate(top)).toEqual(await search.evaluate(top));
    await toolbar.page().setViewportSize({ width: USERS_TABLET_WIDTH, height: 850 });
    expect(await period.evaluate(top)).toBeGreaterThan(await search.evaluate(element => element.getBoundingClientRect().bottom));
    await toolbar.page().setViewportSize({ width: GUIDANCE_MOBILE_WIDTH, height: 850 });
    const fitsViewport = await toolbar.evaluate(panel => {
        const bounds = panel.getBoundingClientRect();
        return bounds.x >= 0 && bounds.right <= document.documentElement.clientWidth && panel.scrollWidth <= panel.clientWidth;
    });
    expect(fitsViewport).toBe(true);
}

test('aligns account status markers and applies advanced filters on desktop and mobile', async ({ page }) => {
    const data = [
        { id: 'confirmed', firstName: 'Анна', lastName: 'Иванова', email: 'confirmed@example.test', isEmailConfirmed: true },
        { id: 'unconfirmed', email: 'pending@example.test', isEmailConfirmed: false },
        { id: 'telegram', email: null, telegramUserId: 794221, isEmailConfirmed: false },
    ].map(account => ({
        firstName: null,
        lastName: null,
        isActive: true,
        createdOnUtc: '2026-12-02T20:05:18Z',
        lastActiveAtUtc: '2026-12-02T21:19:09Z',
        roles: [],
        ...account,
    }));
    await page.setViewportSize({ width: GUIDANCE_DESKTOP_WIDTH, height: 850 });
    await authenticateAdminAsync(page, 'ru');
    await page.route('**/api/v1/admin/users?**', async route => {
        const query = new URL(route.request().url()).searchParams;
        const items = query.get('emailConfirmed') === 'false' ? data.filter(account => account.id === 'unconfirmed') : data;
        await route.fulfill(jsonResponse({ data: items, page: Number(query.get('page')), limit: 20, totalItems: 21, totalPages: 2 }));
    });
    await page.goto('/users?page=2');

    const table = page.getByRole('table');
    const confirmed = table.getByRole('row').filter({ hasText: 'confirmed@example.test' });
    const unconfirmed = table.getByRole('row').filter({ hasText: 'pending@example.test' });
    const telegram = table.getByRole('row').filter({ hasText: 'Telegram' });
    await expect(confirmed.getByRole('img', { name: 'Email подтверждён', exact: true })).toBeVisible();
    await expect(unconfirmed.getByRole('img', { name: 'Email не подтверждён', exact: true })).toBeVisible();
    await expect(telegram.getByRole('img', { name: 'Email не указан', exact: true })).toBeVisible();
    await expect(confirmed.getByRole('cell', { name: /Анна Иванова.*confirmed@example.test/u })).toBeVisible();
    await expect(table.getByRole('columnheader', { name: 'Email подтверждён', exact: true })).toHaveCount(0);
    await expect(confirmed.getByRole('cell', { name: /20:05:18/u })).toBeVisible();
    await expect(confirmed.getByRole('cell', { name: /21:19:09/u })).toBeVisible();
    const iconSizes = await table.getByRole('img').evaluateAll(icons =>
        icons.map(icon => {
            const { width, height, x } = icon.getBoundingClientRect();
            return { width, height, x };
        }),
    );
    expect(iconSizes[0].width).toBeGreaterThan(0);
    expect(iconSizes[0]).toEqual(iconSizes[1]);
    expect(iconSizes[0]).toEqual(iconSizes[2]);

    const openFilters = page.getByRole('button', { name: 'Фильтры', exact: true });
    const dialog = page.getByRole('dialog', { name: 'Фильтры', exact: true });
    const confirmation = dialog.getByRole('button', { name: 'Email подтверждён', exact: true });
    await expect(confirmation).toHaveCount(0);
    await openFilters.click();
    const [fromPosition, toPosition] = await dialog.locator('fd-ui-date-input').evaluateAll(inputs =>
        inputs.map(input => {
            const { x, y } = input.getBoundingClientRect();
            return { x, y };
        }),
    );
    expect(fromPosition.y).toEqual(toPosition.y);
    expect(fromPosition.x).toBeLessThan(toPosition.x);
    await confirmation.click();
    await page.getByRole('option', { name: 'Нет', exact: true }).click();
    await dialog.getByRole('button', { name: 'Отмена', exact: true }).click();
    await expect(page).toHaveURL(/page=2$/u);
    await expect(confirmed).toBeVisible();

    const toolbar = page.locator('.admin-users__filters');
    await checkUserFiltersLayoutAsync(toolbar);
    await openFilters.press('Enter');
    await confirmation.click();
    await page.getByRole('option', { name: 'Нет', exact: true }).click();
    await dialog.getByText('Только кандидаты на письмо', { exact: true }).click();
    await expect(page).toHaveURL(/page=2$/u);
    await dialog.getByRole('button', { name: 'Применить', exact: true }).click();
    await expect(page).toHaveURL(/page=1.*emailConfirmed=false.*feedbackCandidatesOnly=true/u);
    await expect(unconfirmed).toBeVisible();
    await expect(confirmed).toHaveCount(0);

    await toolbar.getByRole('button', { name: /Убрать фильтр.*Email/u }).click();
    await expect(page).toHaveURL(/page=1.*feedbackCandidatesOnly=true/u);
    await expect(confirmed).toBeVisible();
});

for (const [timezoneId, instant, expectedActivity] of [
    ['Asia/Tbilisi', '2026-12-02T21:19:09Z', '21:19:09'],
    ['America/Los_Angeles', '2026-12-02T02:19:09Z', '02:19:09'],
]) {
    test.describe(`Accounts in ${timezoneId}`, () => {
        test.use({ timezoneId });

        test('displays registration and activity in UTC', async ({ page }) => {
            await authenticateAdminAsync(page);
            await mockAdminApiAsync(page, createUsersPage(instant, instant));

            await page.goto('/users');

            const row = page.getByRole('row').filter({ hasText: 'admin@example.com' });
            await expect(row.locator(`time[datetime="${instant}"]`).filter({ hasText: expectedActivity })).toHaveCount(2);
        });
    });
}

async function authenticateAdminAsync(page: Page, language?: 'en' | 'ru'): Promise<void> {
    await page.route('**/api/v1/auth/session', async route =>
        route.fulfill(
            jsonResponse({
                sessionId: '00000000-0000-4000-8000-000000000002',
                roles: ['Admin'],
                user: { id: '00000000-0000-4000-8000-000000000003', language },
            }),
        ),
    );
}

async function mockAdminApiAsync(page: Page, usersPage = createUsersPage()): Promise<void> {
    await page.route('**/api/v1/admin/dashboard/overview?*', async route => {
        const params = new URL(route.request().url()).searchParams;
        const from = params.get('from') ?? '';
        const to = params.get('to') ?? '';
        expect(from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(to).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        await route.fulfill(jsonResponse(createDashboardOverview(from, to)));
    });

    await page.route('**/api/v1/admin/ai-usage/summary**', async route => {
        const summary: AdminAiUsageSummary = {
            totalTokens: 12345,
            inputTokens: 7000,
            outputTokens: 5345,
            byDay: [],
            byOperation: [],
            byModel: [],
            byUser: [],
        };
        await route.fulfill(jsonResponse(summary));
    });

    await page.route('**/api/v1/admin/users**', async route => {
        if (new URL(route.request().url()).pathname.endsWith('/login-summary')) {
            await route.fulfill(jsonResponse([{ key: 'device:Desktop', count: 12 }]));
            return;
        }

        await route.fulfill(jsonResponse(usersPage));
    });

    await page.route('**/api/v1/admin/email-templates**', async route => {
        await route.fulfill(jsonResponse([createEmailTemplate()]));
    });
}

function createDashboardOverview(from: string, to: string): AdminDashboardOverviewHttpResponse {
    const fromUtc = `${from}T00:00:00.000Z`;
    const toUtc = new Date(Date.parse(`${to}T00:00:00Z`) + DAY_MS).toISOString();
    return {
        fromUtc,
        toUtc,
        interval: 'day',
        period: {
            fromUtc,
            toUtc,
            metrics: {
                registrations: 5,
                payingUsers: 2,
                aiTokens: 12345,
                trend: [{ date: fromUtc, registrations: 5, aiTokens: 12345, revenue: [{ currency: 'USD', gross: 25 }] }],
            },
            currencies: [{ currency: 'USD', gross: 25, net: 25, refunds: 0, chargebacks: 0, successfulPayments: 2 }],
        },
        previous: null,
        totalUsersNow: 42,
        premiumUsersNow: 10,
        pendingReportsNow: 0,
    };
}

function createUsersPage(createdOnUtc = '2026-01-01T00:00:00Z', lastActiveAtUtc?: string): Record<string, unknown> {
    return {
        data: [
            {
                id: 'u1',
                email: 'admin@example.com',
                firstName: 'Alex',
                isActive: true,
                isEmailConfirmed: true,
                createdOnUtc,
                lastActiveAtUtc,
                roles: ['Admin'],
                deletedAt: null,
            },
        ],
        page: 1,
        limit: 20,
        totalPages: 1,
        totalItems: 1,
    };
}

function createEmailTemplate(): Record<string, unknown> {
    return {
        id: 't1',
        key: 'email_verification',
        locale: 'en',
        subject: 'Verify your email',
        htmlBody: '<p>Hello</p>',
        textBody: 'Hello',
        isActive: true,
        createdOnUtc: '2026-01-01T00:00:00Z',
        updatedOnUtc: null,
    };
}

function jsonResponse(body: unknown): { status: number; contentType: string; body: string } {
    return {
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(body),
    };
}

function createJwt(payload: Record<string, unknown>): string {
    return `${encodeSegment({ alg: 'none', typ: 'JWT' })}.${encodeSegment(payload)}.signature`;
}

function encodeSegment(value: Record<string, unknown>): string {
    return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}
