/* eslint-disable max-lines-per-function -- Service contract spec intentionally groups endpoint cases. */
import { DOCUMENT } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { environment } from '../../../../environments/environment';
import { adminId, adminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
import { AdminUsersFacade } from '../lib/admin-users.facade';
import type { AdminUser, AdminUserCreate } from '../models/admin-user.models';
import { AdminUsersService } from './admin-users.service';

const LOGIN_EVENTS_PAGE = 1;
const LOGIN_EVENTS_LIMIT = 3;
const ROLE_AUDIT_LIMIT = 10;
const USERS_PAGE = 2;
const USERS_LIMIT = 20;
const USERS_TOTAL_PAGES = 3;
const USERS_TOTAL_ITEMS = 41;

describe('AdminUsersService', () => {
    let service: AdminUsersService;
    let httpMock: HttpTestingController;

    const baseUrl = `${environment.apiUrls.auth.replace(/\/auth$/, '')}/admin/users`;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [AdminUsersService, provideHttpClient(), provideHttpClientTesting()],
        });

        service = TestBed.inject(AdminUsersService);
        httpMock = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        httpMock.verify();
    });

    it('uses the dedicated tester endpoint and preserves an explicit false value', async () => {
        const user = adminId<'user'>('tester-user');
        const url = `${baseUrl}/${user}/tester`;
        const current = firstValueFrom(service.getTester(user));
        httpMock.expectOne({ method: 'GET', url }).flush({ isTester: true });
        await expect(current).resolves.toBe(true);

        const saved = firstValueFrom(service.setTester(user, false));
        const request = httpMock.expectOne({ method: 'PUT', url });
        expect(request.request.body).toEqual({ isTester: false });
        request.flush({ isTester: false });
        await expect(saved).resolves.toBe(false);

        const missing = firstValueFrom(service.getTester(user));
        httpMock.expectOne({ method: 'GET', url }).flush({});
        await expect(missing).rejects.toThrow();
    });

    it('reads and writes manual Premium independently of the user and billing endpoints', async () => {
        const user = adminId<'user'>('grant-user');
        const path = `${baseUrl}/${user}/premium-grant`;
        const grant = { endsAtUtc: adminUtcInstant('2026-12-12T12:30:00.000Z'), reason: 'Test access' };
        const empty = { endsAtUtc: null, reason: null };

        const currentGrant = firstValueFrom(service.getPremiumGrant(user));
        httpMock.expectOne({ method: 'GET', url: path }).flush(empty);
        await expect(currentGrant).resolves.toBeNull();

        const updatedGrant = firstValueFrom(service.setPremiumGrant(user, grant));
        const update = httpMock.expectOne({ method: 'PUT', url: path });
        expect(update.request.body).toEqual(grant);
        update.flush(grant);
        await expect(updatedGrant).resolves.toEqual(grant);

        const revokedGrant = firstValueFrom(service.revokePremiumGrant(user));
        httpMock.expectOne({ method: 'DELETE', url: path }).flush(empty);
        await expect(revokedGrant).resolves.toBeNull();
    });

    it('should request paged users and map response to items', async () => {
        const response = {
            data: [
                {
                    id: adminId<'user'>('u1'),
                    email: 'user@example.com',
                    isActive: true,
                    isEmailConfirmed: true,
                    createdOnUtc: adminUtcInstant('2026-01-01T00:00:00Z'),
                    lastLoginAtUtc: adminUtcInstant('2026-01-04T11:00:00Z'),
                    lastActiveAtUtc: adminUtcInstant('2026-01-06T14:00:00Z'),
                    roles: ['Admin'],
                },
            ],
            page: USERS_PAGE,
            limit: USERS_LIMIT,
            totalPages: USERS_TOTAL_PAGES,
            totalItems: USERS_TOTAL_ITEMS,
        } satisfies {
            data: AdminUser[];
            page: number;
            limit: number;
            totalPages: number;
            totalItems: number;
        };

        const pending = firstValueFrom(service.getUsers(USERS_PAGE, USERS_LIMIT, 'alex', { status: 'inactive', sort: 'last-login-desc' }));

        const req = httpMock.expectOne(
            r =>
                r.url === baseUrl &&
                r.params.get('page') === String(USERS_PAGE) &&
                r.params.get('limit') === String(USERS_LIMIT) &&
                r.params.get('search') === 'alex' &&
                r.params.get('status') === 'inactive',
        );
        expect(req.request.method).toBe('GET');
        expect(req.request.params.getAll('sort')).toEqual(['last-login-desc']);
        req.flush(response);
        const result = await pending;
        expect(result.items).toEqual(response.data);
        expect(result.page).toBe(USERS_PAGE);
        expect(result.limit).toBe(USERS_LIMIT);
        expect(result.totalPages).toBe(USERS_TOTAL_PAGES);
        expect(result.totalItems).toBe(USERS_TOTAL_ITEMS);
    });

    it('reuses the notification key only for subscriptions to the same request', async () => {
        const crypto = TestBed.inject(DOCUMENT).defaultView?.crypto;
        if (crypto === undefined) {
            throw new Error('Expected a browser Crypto object.');
        }
        const firstKey = '11111111-1111-4111-8111-111111111111';
        const nextKey = '22222222-2222-4222-8222-222222222222';
        const generateKey = vi.spyOn(crypto, 'randomUUID').mockReturnValueOnce(firstKey).mockReturnValueOnce(nextKey);
        onTestFinished(() => {
            generateKey.mockRestore();
        });

        const user = adminId<'user'>('selected-user');
        const payload = { type: 'EatingWindowStarted', delaySeconds: 30 } as const;
        const request = service.scheduleTestNotification(user, payload);
        const endpoint = { method: 'POST', url: `${baseUrl}/selected-user/notifications/test` };
        const scheduled = { ...payload, scheduledAtUtc: '2026-10-31T12:00:30Z' };

        for (const key of [firstKey, firstKey, nextKey]) {
            const pending = firstValueFrom(key === firstKey ? request : service.scheduleTestNotification(user, payload));
            const call = httpMock.expectOne(endpoint);
            expect(call.request.headers.get('Idempotency-Key')).toBe(key);
            expect(call.request.body).toEqual({ type: 'EatingWindowStarted', delaySeconds: 30 });
            call.flush(scheduled);
            await expect(pending).resolves.toBeUndefined();
        }
        expect(generateKey).toHaveBeenCalledTimes(2);
    });

    it('fails locally instead of sending a notification without a secure browser idempotency key', () => {
        const crypto = TestBed.inject(DOCUMENT).defaultView?.crypto;
        if (crypto === undefined) {
            throw new Error('Expected a browser Crypto object.');
        }
        const descriptor = Object.getOwnPropertyDescriptor(crypto, 'randomUUID');
        Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: undefined });
        onTestFinished(() => {
            if (descriptor === undefined) {
                Reflect.deleteProperty(crypto, 'randomUUID');
            } else {
                Object.defineProperty(crypto, 'randomUUID', descriptor);
            }
        });

        const user = adminId<'user'>('selected-user');
        expect(() => service.scheduleTestNotification(user, { type: 'EatingWindowStarted', delaySeconds: 30 })).toThrow(
            'A secure browser context is required.',
        );
        httpMock.expectNone(`${baseUrl}/${user}/notifications/test`);
    });

    it('uses the default active status and omits empty account filters and searches', async () => {
        const page = { data: [], page: USERS_PAGE, limit: USERS_LIMIT, totalPages: 1, totalItems: 0 };
        const result = firstValueFrom(service.getUsers(USERS_PAGE, USERS_LIMIT, '', { role: '', emailConfirmed: '' }));
        const request = httpMock.expectOne(candidate => candidate.url === baseUrl);
        expect(request.request.params.keys().sort()).toEqual(['limit', 'page', 'status']);
        expect(request.request.params.get('status')).toBe('active');
        request.flush(page);
        const { data: items, ...expected } = page;
        await expect(result).resolves.toEqual({ ...expected, items });
    });

    it('combines both feedback filters with the existing account filters', async () => {
        const filters = { role: 'Support', feedbackCandidatesOnly: 'true', expiredTrialWithoutSubscriptionOnly: 'true' };
        const result = firstValueFrom(service.getUsers(USERS_PAGE, USERS_LIMIT, null, filters));
        const request = httpMock.expectOne(candidate => candidate.url === baseUrl);
        expect(request.request.params.get('role')).toBe(filters.role);
        expect(request.request.params.getAll('feedbackCandidatesOnly')).toEqual(['true']);
        expect(request.request.params.getAll('expiredTrialWithoutSubscriptionOnly')).toEqual(['true']);
        request.flush({ data: [], page: USERS_PAGE, limit: USERS_LIMIT, totalPages: 1, totalItems: 0 });
        await expect(result).resolves.toMatchObject({ items: [] });
    });

    it('reads the approved email content and confirms using only its token for the selected account', async () => {
        const userId = adminId<'user'>('feedback-user');
        const path = `${baseUrl}/${userId}/diary-feedback`;
        const draft = {
            status: 'ready',
            recipient: 'feedback@example.com',
            language: 'ru',
            subject: 'Вопрос о дневнике',
            htmlBody: '<p>Как вам дневник?</p>',
            textBody: 'Как вам дневник?',
            confirmationToken: 'preview-token',
        };
        const preview = firstValueFrom(service.getDiaryFeedbackPreview(userId));
        httpMock.expectOne({ method: 'GET', url: path }).flush(draft);
        await expect(preview).resolves.toEqual(draft);

        const confirmation = firstValueFrom(service.queueDiaryFeedback(userId, draft.confirmationToken));
        const request = httpMock.expectOne({ method: 'POST', url: path });
        expect(request.request.body).toEqual({ confirmationToken: draft.confirmationToken });
        request.flush(null, { status: 204, statusText: 'No Content' });
        await expect(confirmation).resolves.toBeNull();
    });

    it.each([{ status: 'queued' }, { status: 'recipient_unavailable' }, { status: 'template_unavailable', language: 'en' }])(
        'preserves the server preview state $status',
        async payload => {
            const userId = adminId<'user'>('feedback-user');
            const preview = firstValueFrom(service.getDiaryFeedbackPreview(userId));
            httpMock.expectOne({ method: 'GET', url: `${baseUrl}/${userId}/diary-feedback` }).flush(payload);
            await expect(preview).resolves.toEqual(payload);
        },
    );

    it.each([
        { body: { status: 'unexpected', language: 'en' }, error: 'Unknown diary feedback preview status.' },
        { body: { status: 'ready', language: 'en' }, error: 'API response is missing required field: recipient.' },
    ])('rejects malformed feedback preview $body.status', async ({ body, error }) => {
        const userId = adminId<'user'>('feedback-user');
        const preview = firstValueFrom(service.getDiaryFeedbackPreview(userId));
        const rejection = expect(preview).rejects.toThrow(error);
        httpMock.expectOne({ method: 'GET', url: `${baseUrl}/${userId}/diary-feedback` }).flush(body);
        await rejection;
    });

    it('should patch user update payload', async () => {
        const payload = {
            isActive: false,
            isEmailConfirmed: true,
            roles: ['Support'],
            language: 'ru',
        };

        const pending = firstValueFrom(service.updateUser(adminId<'user'>('u1'), payload));

        const req = httpMock.expectOne(`${baseUrl}/u1`);
        expect(req.request.method).toBe('PATCH');
        expect(req.request.body).toEqual(payload);
        req.flush({
            id: 'u1',
            email: 'user@example.com',
            language: 'ru',
            isActive: false,
            isEmailConfirmed: true,
            createdOnUtc: '2026-01-01T00:00:00Z',
            roles: ['Support'],
        });
        const result = await pending;
        expect(result.id).toBe('u1');
        expect(result.language).toBe('ru');
    });

    it('should patch user password payload', async () => {
        const pending = firstValueFrom(service.setPassword(adminId<'user'>('u1'), { newPassword: 'NewPassword123!' }));

        const req = httpMock.expectOne(`${baseUrl}/u1/password`);
        expect(req.request.method).toBe('PATCH');
        expect(req.request.body).toEqual({ newPassword: 'NewPassword123!' });
        req.flush(null);
        await expect(pending).resolves.toBeNull();
    });

    it('should request user details by id', async () => {
        const diaryActivity = {
            mealCount: 4,
            activeDayCount: 2,
            lastMealAddedAtUtc: adminUtcInstant('2026-01-04T14:18:00Z'),
        };
        const pending = firstValueFrom(service.getUser(adminId<'user'>('u1')));

        const req = httpMock.expectOne(`${baseUrl}/u1`);
        expect(req.request.method).toBe('GET');
        req.flush({
            id: 'u1',
            email: 'user@example.com',
            isActive: true,
            isEmailConfirmed: true,
            createdOnUtc: '2026-01-01T00:00:00Z',
            diaryActivity,
            roles: [],
        });
        const result = await pending;
        expect(result.id).toBe('u1');
        expect(result.diaryActivity).toEqual(diaryActivity);
    });

    it('normalizes an omitted last meal timestamp for a user with no diary entries', async () => {
        const result = firstValueFrom(service.getUser(adminId<'user'>('u1')));
        httpMock.expectOne(`${baseUrl}/u1`).flush({
            id: 'u1',
            isActive: true,
            isEmailConfirmed: true,
            createdOnUtc: '2026-01-01T00:00:00Z',
            diaryActivity: { mealCount: 0, activeDayCount: 0 },
            roles: [],
        });

        const { diaryActivity } = await result;
        expect(diaryActivity).toEqual({ mealCount: 0, activeDayCount: 0, lastMealAddedAtUtc: null });
    });

    it.each([
        { name: 'provided', date: '2030-03-14T06:00:00Z' },
        { name: 'omitted', date: undefined },
    ])('maps $name Premium access instants from the account response', async ({ date }) => {
        const result = firstValueFrom(service.getUser(adminId<'user'>('u1')));
        const flags = {
            hasSubscriptionAccess: false,
            hasRoleAccess: false,
            hasManualAccess: false,
            hasTrialAccess: false,
            hasTrialEnded: false,
        };
        httpMock.expectOne(`${baseUrl}/u1`).flush({
            id: 'u1',
            isActive: true,
            isEmailConfirmed: true,
            createdOnUtc: '2026-01-01T00:00:00Z',
            roles: [],
            premiumAccess: {
                ...flags,
                subscriptionPeriodEndsAtUtc: date,
                roleEndsAtUtc: date,
                manualGrantEndsAtUtc: date,
                trialStartedAtUtc: date,
                trialEndsAtUtc: date,
            },
        });

        const expected = date === undefined ? null : adminUtcInstant(date);
        const user = await result;
        expect(user.premiumAccess).toEqual({
            ...flags,
            subscriptionPeriodEndsAtUtc: expected,
            roleEndsAtUtc: expected,
            manualGrantEndsAtUtc: expected,
            trialStartedAtUtc: expected,
            trialEndsAtUtc: expected,
        });
    });

    it('sends a single server sort while filtering login events by user id', async () => {
        const pending = firstValueFrom(
            service.getLoginEvents(LOGIN_EVENTS_PAGE, LOGIN_EVENTS_LIMIT, null, { userId: 'u1', sort: 'device-desc' }),
        );

        const req = httpMock.expectOne(
            r =>
                r.url === `${baseUrl}/login-events` &&
                r.params.get('page') === String(LOGIN_EVENTS_PAGE) &&
                r.params.get('limit') === String(LOGIN_EVENTS_LIMIT) &&
                r.params.get('userId') === 'u1',
        );
        expect(req.request.method).toBe('GET');
        expect(req.request.params.getAll('sort')).toEqual(['device-desc']);
        req.flush({
            data: [],
            page: LOGIN_EVENTS_PAGE,
            limit: LOGIN_EVENTS_LIMIT,
            totalPages: 0,
            totalItems: 0,
        });
        const result = await pending;
        expect(result.items).toEqual([]);
    });

    it('should request user role audit by user id', async () => {
        const pending = firstValueFrom(service.getUserRoleAudit(adminId<'user'>('u1'), ROLE_AUDIT_LIMIT));

        const req = httpMock.expectOne(r => r.url === `${baseUrl}/u1/role-audit` && r.params.get('limit') === String(ROLE_AUDIT_LIMIT));
        expect(req.request.method).toBe('GET');
        req.flush([]);
        await expect(pending).resolves.toEqual([]);
    });

    it('sends account creation preferences and maps a returned account without an email address', async () => {
        const payload: AdminUserCreate = {
            email: 'created@example.test',
            language: 'en',
            roles: ['User'],
            generatePassword: true,
            isEmailConfirmed: false,
            sendCredentialsEmail: true,
            requirePasswordChange: true,
        };
        const result = firstValueFrom(service.createUser(payload));
        const request = httpMock.expectOne({ method: 'POST', url: baseUrl });
        expect(request.request.body).toEqual(payload);
        request.flush({
            user: {
                id: 'created-user',
                isActive: true,
                isEmailConfirmed: false,
                roles: ['User'],
                createdOnUtc: '2026-01-01T00:00:00Z',
            },
            temporaryPassword: 'generated-fixture',
            credentialsEmailQueued: true,
        });

        await expect(result).resolves.toMatchObject({
            user: { id: 'created-user', email: null, roles: ['User'] },
            temporaryPassword: 'generated-fixture',
            credentialsEmailQueued: true,
        });
    });

    it('maps one-use impersonation results and paged session audit data while retaining the selected identities', async () => {
        const user = adminId<'user'>('selected-user');
        const actor = 'current-admin';
        const reason = 'Support case review';
        const started = firstValueFrom(service.startImpersonation(user, reason));
        const create = httpMock.expectOne({ method: 'POST', url: `${baseUrl}/${user}/impersonation` });
        expect(create.request.body).toEqual({ reason });
        create.flush({ code: 'one-use-fixture', targetUserId: user, actorUserId: actor, reason });
        await expect(started).resolves.toEqual({
            code: 'one-use-fixture',
            targetUserId: user,
            actorUserId: actor,
            reason,
            targetEmail: null,
        });

        const startedAtUtc = '2026-01-02T03:04:05Z';
        const loaded = firstValueFrom(service.getImpersonationSessions(USERS_PAGE, USERS_LIMIT, reason, { actorId: actor }));
        const list = httpMock.expectOne(request => request.url === `${baseUrl}/impersonation-sessions`);
        expect(list.request.params.get('actorId')).toBe(actor);
        expect(list.request.params.get('search')).toBe(reason);
        const entry = {
            id: 'session-fixture',
            actorUserId: actor,
            targetUserId: user,
            reason,
            startedAtUtc,
            actorEmail: 'admin@example.test',
        };
        list.flush({ data: [entry], page: USERS_PAGE, limit: USERS_LIMIT, totalPages: USERS_TOTAL_PAGES, totalItems: USERS_TOTAL_ITEMS });
        await expect(loaded).resolves.toEqual({
            items: [{ ...entry, targetEmail: null }],
            page: USERS_PAGE,
            limit: USERS_LIMIT,
            totalPages: USERS_TOTAL_PAGES,
            totalItems: USERS_TOTAL_ITEMS,
        });
    });

    it('lists the selected account sessions without free-text search and preserves a missing actor email', async () => {
        const target = adminId<'user'>('selected-user');
        const loaded = firstValueFrom(service.getImpersonationSessions(1, USERS_LIMIT, null, { targetId: target }));
        const request = httpMock.expectOne(candidate => candidate.url === `${baseUrl}/impersonation-sessions`);
        expect(request.request.params.has('search')).toBe(false);
        expect(request.request.params.get('targetId')).toBe(target);
        const session = {
            id: 'session-fixture',
            actorUserId: 'admin-user',
            targetUserId: target,
            targetEmail: 'selected@example.test',
            reason: 'Support case review',
            startedAtUtc: '2026-01-02T03:04:05Z',
        };
        request.flush({ data: [session], page: 1, limit: USERS_LIMIT, totalPages: 1, totalItems: 1 });
        await expect(loaded).resolves.toMatchObject({ items: [{ ...session, actorEmail: null }] });
    });

    it('keeps masked login audit metadata and maps role audit and device summaries', async () => {
        const userId = adminId<'user'>('selected-user');
        const at = '2026-01-02T03:04:05Z';
        const login = {
            id: 'login-fixture',
            userId,
            authProvider: 'Google',
            loggedInAtUtc: at,
            deviceType: 'Mobile',
            maskedIpAddress: '192.0.2.*',
        };
        const history = firstValueFrom(service.getLoginEvents(LOGIN_EVENTS_PAGE, LOGIN_EVENTS_LIMIT, 'Mobile', { userId }));
        const loginRequest = httpMock.expectOne(request => request.url === `${baseUrl}/login-events`);
        expect(loginRequest.request.params.get('search')).toBe('Mobile');
        expect(loginRequest.request.params.get('userId')).toBe(userId);
        loginRequest.flush({ data: [login], page: LOGIN_EVENTS_PAGE, limit: LOGIN_EVENTS_LIMIT, totalPages: 1, totalItems: 1 });
        await expect(history).resolves.toMatchObject({ items: [{ ...login, userEmail: null }] });

        const auditEntry = { id: 'audit-fixture', userId, roleName: 'User', action: 'Grant', source: 'Administration', occurredAtUtc: at };
        const audit = firstValueFrom(service.getUserRoleAudit(userId));
        httpMock.expectOne(request => request.url === `${baseUrl}/${userId}/role-audit`).flush([auditEntry]);
        await expect(audit).resolves.toEqual([auditEntry]);

        const device = { key: 'Mobile', count: 1, lastSeenAtUtc: at };
        const summary = firstValueFrom(TestBed.inject(AdminUsersFacade).getLoginSummary());
        httpMock.expectOne({ method: 'GET', url: `${baseUrl}/login-summary` }).flush([device]);
        await expect(summary).resolves.toEqual([device]);
    });

    it('rejects an incomplete manual grant instead of inventing a reason', async () => {
        const selected = adminId<'user'>('selected-user');
        const result = firstValueFrom(service.getPremiumGrant(selected));
        httpMock.expectOne({ method: 'GET', url: `${baseUrl}/${selected}/premium-grant` }).flush({ endsAtUtc: '2026-07-01T12:00:00Z' });
        await expect(result).rejects.toThrow('reason');
    });
});
