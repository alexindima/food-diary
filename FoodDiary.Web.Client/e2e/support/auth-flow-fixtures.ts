import { MessageType } from '@microsoft/signalr';
import { expect, type Page, type WebSocketRoute } from '@playwright/test';

import type { UserHttpResponse } from '../../src/app/shared/api/sdk/generated/model/user-http-response';
import { consentingPrivacyFixture, userFixture } from '../../src/testing/api-fixtures';
import { createEnabledFeatures } from './client-api-fixtures';
import { jsonFixture, OpenApiFixtures } from './openapi-fixtures.mjs';

const RECORD_SEPARATOR = '\u001E';
const HUB_PING = JSON.stringify({ type: MessageType.Ping }) + RECORD_SEPARATOR;
const HTTP_NO_CONTENT = 204;
const PROFILE_PREFERENCES = {
    pushNotificationsEnabled: false,
    mealReminderEnabled: false,
    mealReminderMinuteOfDay: 1200,
    weightReminderEnabled: false,
    weightReminderMinuteOfDay: 540,
    weightReminderIsoDayOfWeek: 7,
    fastingPushNotificationsEnabled: false,
    socialPushNotificationsEnabled: false,
    fastingCheckInReminderHours: 4,
    fastingCheckInFollowUpReminderHours: 2,
};
const PASSKEY_AUTOFILL_OPTIONS = {
    state: 'autofill-fixture',
    optionsJson: JSON.stringify({
        challenge: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8',
        userVerification: 'required',
        allowCredentials: [],
    }),
};
const contract = new OpenApiFixtures();

type HubHandshakeState = { handshakes: number };

function handleHubMessages(socket: WebSocketRoute, state: HubHandshakeState): void {
    socket.onMessage(message => {
        const frame = message.toString();
        if (frame.includes('"protocol":"json"')) {
            state.handshakes++;
            socket.send(`{}${RECORD_SEPARATOR}`);
        } else if (frame === HUB_PING) {
            // Keep long-lived pages connected without a timer that outlives the socket.
            socket.send(HUB_PING);
        }
    });
}

export async function seedClientSessionAsync(page: Page, user: UserHttpResponse): Promise<void> {
    if (user.id === undefined) {
        throw new Error('The synthetic session requires an owning user ID.');
    }
    let authenticated = true;
    await page.route('**/api/v1/auth/session', async route => {
        if (!authenticated) {
            contract.assertResponse('POST', route.request().url(), HTTP_NO_CONTENT, undefined);
            await route.fulfill({ status: HTTP_NO_CONTENT });
            return;
        }
        await route.fulfill(
            jsonFixture(contract, 'POST', route.request().url(), {
                sessionId: '00000000-0000-4000-8000-000000000002',
                roles: ['User'],
                user,
            }),
        );
    });
    await page.route('**/api/v1/auth/logout', async route => {
        authenticated = false;
        await route.fulfill({ status: 204 });
    });
}

export async function installClientAuthApiAsync(
    page: Page,
    user = userFixture(),
): Promise<{
    user: UserHttpResponse;
    profileRequests: number;
    authenticated: boolean;
    unexpectedRequests: string[];
}> {
    const state = { user, authenticated: false, profileRequests: 0, unexpectedRequests: [] as string[] };
    await page.route('**/hubs/**', async route => {
        await route.abort('blockedbyclient');
    });
    await installNotificationHubAsync(page);
    await page.route('**/api/v1/**', async route => {
        const { pathname } = new URL(route.request().url());
        const method = route.request().method();
        if (method === 'POST' && pathname === '/api/v1/auth/passkeys/login/options') {
            await route.fulfill(jsonFixture(contract, method, pathname, PASSKEY_AUTOFILL_OPTIONS));
            return;
        }
        if (method === 'POST' && pathname === '/api/v1/auth/session') {
            if (!state.authenticated) {
                contract.assertResponse(method, pathname, HTTP_NO_CONTENT, undefined);
                await route.fulfill({ status: HTTP_NO_CONTENT });
                return;
            }
            await route.fulfill(
                jsonFixture(contract, method, pathname, {
                    sessionId: '00000000-0000-4000-8000-000000000002',
                    roles: ['User'],
                    user: state.user,
                }),
            );
            return;
        }
        if (
            method === 'POST' &&
            ['/api/v1/marketing/attribution-events', '/api/v1/auth/logout', '/api/v1/logs', '/api/v1/users/activity'].includes(pathname)
        ) {
            contract.assertResponse(method, pathname, HTTP_NO_CONTENT, undefined);
            await route.fulfill({ status: HTTP_NO_CONTENT });
            return;
        }
        const responses: Partial<Record<string, () => unknown>> = {
            '/api/v1/auth/facebook/configuration': () => ({ enabled: false }),
            '/api/v1/auth/facebook/status': () => ({ enabled: false, linked: false }),
            '/api/v1/auth/telegram/configuration': () => ({ loginEnabled: true, registrationEnabled: true, oidcEnabled: true }),
            '/api/v1/features': createEnabledFeatures,
            '/api/v1/users/privacy': consentingPrivacyFixture,
            '/api/v1/users/info': () => {
                state.profileRequests++;
                return state.user;
            },
            '/api/v1/users/overview': () => ({
                user: state.user,
                notificationPreferences: PROFILE_PREFERENCES,
                webPushSubscriptions: [],
                dietologistRelationship: null,
            }),
            '/api/v1/notifications/overview': () => ({ items: [], unreadCount: 0 }),
            '/api/v1/notifications/unread-count': () => ({ count: 0 }),
            '/api/v1/notifications': () => [],
            '/api/v1/dashboard': dashboardFixture,
            '/api/v1/products/recent': () => [],
            '/api/v1/statistics/summary': () => ({ nutrition: [], weight: [], waist: [], days: [] }),
        };
        const response = responses[pathname];
        if (method !== 'GET' || response === undefined) {
            state.unexpectedRequests.push(`${method} ${pathname}`);
            await route.abort('blockedbyclient');
            return;
        }
        await route.fulfill(jsonFixture(contract, method, pathname, response()));
    });
    return state;
}

export async function installVerificationHubAsync(page: Page): Promise<{
    connections: number;
    handshakes: number;
    closes: number;
    verify: () => void;
}> {
    let connection: WebSocketRoute | undefined;
    const state = {
        connections: 0,
        handshakes: 0,
        closes: 0,
        verify: (): void => {
            if (connection === undefined || state.handshakes === 0) {
                throw new Error('Wait for the real SignalR client handshake before sending verification.');
            }
            connection.send(`${JSON.stringify({ type: 1, target: 'EmailVerified', arguments: [] })}${RECORD_SEPARATOR}`);
        },
    };
    await installHubNegotiationAsync(page, 'email-verification');
    await page.routeWebSocket(/\/hubs\/email-verification(?:\?|$)/u, socket => {
        state.connections++;
        connection = socket;
        let closing = false;
        handleHubMessages(socket, state);
        socket.onClose(async () => {
            // Playwright echoes the close acknowledgement through onClose. Count each closed socket once.
            if (closing) {
                return;
            }
            closing = true;
            await socket.close();
            state.closes++;
        });
    });
    return state;
}

export async function installNotificationHubAsync(page: Page): Promise<HubHandshakeState> {
    const state = { handshakes: 0 };
    await installHubNegotiationAsync(page, 'notifications');
    await page.routeWebSocket(/\/hubs\/notifications(?:\?|$)/u, socket => {
        handleHubMessages(socket, state);
    });
    page.on('console', message => {
        if (message.type() === 'error') {
            expect
                .soft(message.text(), 'The mocked SignalR connection should remain healthy')
                .not.toMatch(/Notification SignalR connection failed|Server timeout elapsed without receiving a message/u);
        }
    });
    return state;
}

async function installHubNegotiationAsync(page: Page, hub: 'email-verification' | 'notifications'): Promise<void> {
    await page.route(`**/hubs/${hub}/negotiate?*`, async route => {
        await route.fulfill({
            json: {
                negotiateVersion: 1,
                connectionId: `synthetic-${hub}-connection`,
                connectionToken: `synthetic-${hub}-connection`,
                availableTransports: [{ transport: 'WebSockets', transferFormats: ['Text'] }],
            },
        });
    });
}

function dashboardFixture(): Record<string, unknown> {
    return {
        date: '2026-04-19T00:00:00Z',
        dateTo: '2026-04-19T00:00:00Z',
        dailyGoal: 1900,
        weeklyCalorieGoal: 13300,
        statistics: {
            totalCalories: 0,
            averageProteins: 0,
            averageFats: 0,
            averageCarbs: 0,
            averageFiber: 0,
            proteinGoal: 120,
            fatGoal: 60,
            carbGoal: 180,
            fiberGoal: 30,
        },
        weeklyCalories: [],
        weight: { latest: null, previous: null, desiredWeightKg: null },
        waist: { latest: null, previous: null, desiredWaistCm: null },
        meals: { items: [], total: 0 },
        hydration: { dateUtc: '2026-04-19T00:00:00Z', goalMl: 2200, totalMl: 0 },
        advice: null,
        currentFastingSession: null,
        weightTrend: [],
        waistTrend: [],
        dashboardLayout: null,
        caloriesBurned: 0,
    };
}
