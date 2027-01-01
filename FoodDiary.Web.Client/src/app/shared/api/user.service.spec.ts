import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, type Observable } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../environments/environment';
import { SKIP_GLOBAL_LOADING } from '../../constants/global-loading-context.tokens';
import { SessionEventsService } from '../auth/session-events.service';
import { imageSelection } from '../models/image-upload.data';
import { calendarDate, utcInstant } from '../models/semantics/date-value';
import { entityId } from '../models/semantics/entity-id';
import { type ChangePasswordRequest, UpdateUserAppearanceDto, UpdateUserDto, type User } from '../models/user.data';
import { PrivacyConsentPurpose } from '../privacy/privacy-consent-purpose';
import { PRIVACY_NOTICE_VERSION } from '../privacy/privacy-notice-version';
import type { UserHttpResponse } from './sdk/generated/model/user-http-response';
import type { WaistGoalHistoryPageHttpResponse } from './sdk/generated/model/waist-goal-history-page-http-response';
import type { WeightGoalHistoryPageHttpResponse } from './sdk/generated/model/weight-goal-history-page-http-response';
import { type UserProfileOverview, UserService } from './user.service';

const DESIRED_WAIST = 80;

const BASE_URL = environment.apiUrls.users;
const USER_CALORIES = 2000;
const FASTING_CHECK_IN_REMINDER_HOURS = 12;
const FASTING_CHECK_IN_FOLLOW_UP_REMINDER_HOURS = 20;
const DESIRED_WEIGHT = 75;
const UPDATED_DESIRED_WEIGHT = 70;
const UPDATED_THEME = 'dark';
const UPDATED_UI_STYLE = 'compact';
const UPDATED_PROFILE_HEIGHT_CM = 175;
const MOCK_USER: User = {
    id: entityId<'user'>('user-1'),
    email: 'test@example.com',
    hasPassword: true,
    firstName: 'test-user',
    calories: USER_CALORIES,
    pushNotificationsEnabled: true,
    fastingPushNotificationsEnabled: false,
    socialPushNotificationsEnabled: true,
    fastingCheckInReminderHours: FASTING_CHECK_IN_REMINDER_HOURS,
    fastingCheckInFollowUpReminderHours: FASTING_CHECK_IN_FOLLOW_UP_REMINDER_HOURS,
    isActive: true,
    isEmailConfirmed: true,
};

let service: UserService;
let sessionEvents: SessionEventsService;
let httpMock: HttpTestingController;

beforeEach(() => {
    TestBed.configureTestingModule({
        providers: [UserService, provideHttpClient(), provideHttpClientTesting()],
    });

    service = TestBed.inject(UserService);
    sessionEvents = TestBed.inject(SessionEventsService);
    httpMock = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    httpMock.verify();
});

describe('UserService info', () => {
    it('keeps a returned birth date as a calendar string', async () => {
        const pending = firstValueFrom(service.getInfo());
        httpMock.expectOne(`${BASE_URL}/info`).flush({ ...MOCK_USER, birthDate: calendarDate('2000-10-02') });
        const user = await pending;
        expect(user?.birthDate).toBe('2000-10-02');
    });
    it('should get user info and update signal', async () => {
        const pending = firstValueFrom(service.getInfo());

        const req = httpMock.expectOne(`${BASE_URL}/info`);
        expect(req.request.method).toBe('GET');
        req.flush(MOCK_USER);
        await expect(pending).resolves.toEqual(MOCK_USER);

        expect(service.user()).toEqual(MOCK_USER);
    });

    it('should return null on getInfo error', async () => {
        const pending = firstValueFrom(service.getInfo());

        const req = httpMock.expectOne(`${BASE_URL}/info`);
        req.flush('Server error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        await expect(pending).resolves.toBeNull();

        expect(service.user()).toBeNull();
    });

    it('should get user info silently when requested', async () => {
        const pending = firstValueFrom(service.getInfoSilently());

        const req = httpMock.expectOne(`${BASE_URL}/info`);
        expect(req.request.method).toBe('GET');
        expect(req.request.context.get(SKIP_GLOBAL_LOADING)).toBe(true);
        req.flush(MOCK_USER);
        await expect(pending).resolves.toEqual(MOCK_USER);
    });

    it('should update user and update signal', async () => {
        const updateData = new UpdateUserDto({ firstName: 'updated-user' });
        const updatedUser: User = { ...MOCK_USER, firstName: 'updated-user' };

        const pending = firstValueFrom(service.update(updateData));

        const req = httpMock.expectOne(`${BASE_URL}/info`);
        expect(req.request.method).toBe('PATCH');
        expect(req.request.body).toEqual(updateData);
        req.flush(updatedUser);
        await expect(pending).resolves.toEqual(updatedUser);

        expect(service.user()).toEqual(updatedUser);
    });

    it('should update appearance and update signal', async () => {
        const appearance = new UpdateUserAppearanceDto({ theme: UPDATED_THEME, uiStyle: UPDATED_UI_STYLE });
        const updatedUser: User = { ...MOCK_USER, theme: UPDATED_THEME, uiStyle: UPDATED_UI_STYLE };

        const pending = firstValueFrom(service.updateAppearance(appearance));

        const req = httpMock.expectOne(`${BASE_URL}/preferences/appearance`);
        expect(req.request.method).toBe('PATCH');
        expect(req.request.body).toEqual(appearance);
        req.flush(updatedUser);
        await expect(pending).resolves.toEqual(updatedUser);

        expect(service.user()).toEqual(updatedUser);
    });

    it('should clear user signal', () => {
        setCurrentUser();

        service.clearUser();

        expect(service.user()).toBeNull();
    });

    it('should clear cached user when session ends', () => {
        setCurrentUser();

        sessionEvents.notifySessionEnded();

        expect(service.user()).toBeNull();
    });

    it('should clear cached user when a new authenticated session starts', () => {
        setCurrentUser();

        sessionEvents.notifyAuthenticated();

        expect(service.user()).toBeNull();
    });
});

describe('UserService session ownership', () => {
    const reads = ['getInfo', 'getInfoSilently', 'getOverview'] as const;

    it('does not apply a startup profile over a pending or completed fresh read', async () => {
        const read = firstValueFrom(service.getInfoSilently({ fresh: true }));
        service.seedRestoredProfile(MOCK_USER);
        expect(service.user()).toBeNull();
        httpMock.expectOne(`${BASE_URL}/info`).flush({ ...MOCK_USER, firstName: 'updated' });
        await read;
        service.seedRestoredProfile(MOCK_USER);
        expect(service.user()?.firstName).toBe('updated');
    });

    it('clears a seeded profile on sign-out and rejects a late seed', () => {
        service.seedRestoredProfile(MOCK_USER);
        expect(service.user()).toEqual(MOCK_USER);
        sessionEvents.notifySessionEnded();
        service.seedRestoredProfile(MOCK_USER);
        expect(service.user()).toBeNull();
    });

    it('does not let a deferred silent read from an old session join or replace the current session cache', () => {
        const oldRead = service.getInfoSilently();
        sessionEvents.notifyAuthenticated();
        const newUser: User = { ...MOCK_USER, firstName: 'current-account' };
        setCurrentUser(newUser);

        const received = vi.fn();
        oldRead.subscribe(received);
        httpMock.expectOne(`${BASE_URL}/info`).flush(MOCK_USER);

        expect(received).toHaveBeenCalledExactlyOnceWith(MOCK_USER);
        expect(service.user()).toEqual(newUser);
    });

    it.each(reads)('does not repopulate cleared user state from a late %s success', method => {
        const next = vi.fn();
        const request: Observable<unknown> = service[method]();
        request.subscribe(next);
        const pending = httpMock.expectOne(`${BASE_URL}/${method === 'getOverview' ? 'overview' : 'info'}`);

        sessionEvents.notifySessionEnded();
        const response = method === 'getOverview' ? overviewForUser(MOCK_USER) : MOCK_USER;
        pending.flush(response);

        expect(next).toHaveBeenCalledWith(response);
        expect(service.user()).toBeNull();
    });

    it.each(reads)('keeps the new session user after a late %s success', method => {
        const request: Observable<unknown> = service[method]();
        request.subscribe();
        const pending = httpMock.expectOne(`${BASE_URL}/${method === 'getOverview' ? 'overview' : 'info'}`);

        sessionEvents.notifyAuthenticated();
        const newSessionUser: User = { ...MOCK_USER, firstName: 'new-session-user' };
        setCurrentUser(newSessionUser);
        pending.flush(method === 'getOverview' ? overviewForUser(MOCK_USER) : MOCK_USER);

        expect(service.user()).toEqual(newSessionUser);
    });

    it.each(reads)('keeps the same account relogin state after a late %s error', method => {
        const next = vi.fn();
        const request: Observable<unknown> = service[method]();
        request.subscribe(next);
        const pending = httpMock.expectOne(`${BASE_URL}/${method === 'getOverview' ? 'overview' : 'info'}`);

        sessionEvents.notifySessionEnded();
        sessionEvents.notifyAuthenticated();
        const newSessionUser: User = { ...MOCK_USER, firstName: 'relogged-in-user' };
        setCurrentUser(newSessionUser);
        pending.flush('offline', { status: HttpStatusCode.ServiceUnavailable, statusText: 'Unavailable' });

        expect(next).toHaveBeenCalledWith(null);
        expect(service.user()).toEqual(newSessionUser);
    });

    it('invalidates an outstanding user read when the cache is explicitly cleared', () => {
        service.getInfo().subscribe();
        const pending = httpMock.expectOne(`${BASE_URL}/info`);

        service.clearUser();
        pending.flush(MOCK_USER);

        expect(service.user()).toBeNull();
    });
});

describe('UserService mutation session ownership', () => {
    it.each([
        { action: 'update', endpoint: 'info', response: MOCK_USER },
        { action: 'updateAppearance', endpoint: 'preferences/appearance', response: MOCK_USER },
        { action: 'updateDashboardLayout', endpoint: 'info', response: MOCK_USER },
        { action: 'setPassword', endpoint: 'password/set', response: null },
        { action: 'acceptAiConsent', endpoint: 'privacy', response: null },
        { action: 'revokeAiConsent', endpoint: 'ai-consent', response: null },
        { action: 'deleteCurrentUser', endpoint: '', response: null },
    ] as const)('ignores old-session cache effects from $action after the same account logs in again', ({ action, endpoint, response }) => {
        const next = vi.fn();
        let request: Observable<unknown>;
        switch (action) {
            case 'update': {
                request = service.update(new UpdateUserDto({ firstName: 'old-session-edit' }));
                break;
            }
            case 'updateAppearance': {
                request = service.updateAppearance(new UpdateUserAppearanceDto({ theme: 'dark' }));
                break;
            }
            case 'updateDashboardLayout': {
                request = service.updateDashboardLayout({ web: ['summary'], mobile: ['summary'] });
                break;
            }
            case 'setPassword': {
                request = service.setPassword({ newPassword: 'test-only-password' });
                break;
            }
            case 'acceptAiConsent':
            case 'revokeAiConsent':
            case 'deleteCurrentUser': {
                request = service[action]();
            }
        }
        request.subscribe(next);
        const pending = httpMock.expectOne(endpoint.length > 0 ? `${BASE_URL}/${endpoint}` : BASE_URL);

        sessionEvents.notifySessionEnded();
        sessionEvents.notifyAuthenticated();
        const newSessionUser: User = {
            ...MOCK_USER,
            firstName: 'relogged-in-user',
            hasPassword: false,
            aiConsentAcceptedAt: utcInstant('2026-10-21T12:00:00Z'),
        };
        setCurrentUser(newSessionUser);
        pending.flush(response);

        expect(next).toHaveBeenCalledOnce();
        expect(service.user()).toEqual(newSessionUser);
    });
});

describe('UserService same-session read freshness', () => {
    it.each([
        { method: 'getInfo', path: 'info', fails: false },
        { method: 'getInfoSilently', path: 'info', fails: true },
        { method: 'getOverview', path: 'overview', fails: false },
    ] as const)('does not publish a late $method after a profile save (failure: $fails)', ({ method, path, fails }) => {
        const read: Observable<unknown> = service[method]();
        const next = vi.fn();
        read.subscribe(next);
        const pending = httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/${path}` });
        const saved = { ...MOCK_USER, firstName: 'saved-profile' };
        service.update(new UpdateUserDto({ firstName: saved.firstName })).subscribe();
        httpMock.expectOne({ method: 'PATCH', url: `${BASE_URL}/info` }).flush(saved);

        const response = method === 'getOverview' ? overviewForUser(MOCK_USER) : MOCK_USER;
        if (fails) {
            pending.flush(null, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Unavailable' });
        } else {
            pending.flush(response);
        }

        expect(next).toHaveBeenCalledWith(fails ? null : response);
        expect(service.user()).toEqual(saved);
    });

    it('shares the pending silent profile request and reads again once it completes', async () => {
        const first = firstValueFrom(service.getInfoSilently());
        const second = firstValueFrom(service.getInfoSilently());
        const requests = httpMock.match({ method: 'GET', url: `${BASE_URL}/info` });
        for (const request of requests) {
            expect(request.request.context.get(SKIP_GLOBAL_LOADING)).toBe(true);
            request.flush(MOCK_USER);
        }

        expect(requests).toHaveLength(1);
        await expect(Promise.all([first, second])).resolves.toEqual([MOCK_USER, MOCK_USER]);
        const next = firstValueFrom(service.getInfoSilently());
        const fresh = { ...MOCK_USER, firstName: 'fresh-profile' };
        httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/info` }).flush(fresh);
        await expect(next).resolves.toEqual(fresh);
    });

    it('starts a fresh read after a mutation and ignores an older response even before the new read completes', async () => {
        setCurrentUser(MOCK_USER);
        const first = firstValueFrom(service.getInfoSilently());
        const oldRequest = httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/info` });
        const next = firstValueFrom(service.getInfoSilently({ fresh: true }));
        const freshRequest = httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/info` });
        const stale = { ...MOCK_USER, firstName: 'old-profile' };
        const updated = { ...MOCK_USER, firstName: 'updated-profile' };

        oldRequest.flush(stale);
        expect(service.user()?.firstName).toBe(MOCK_USER.firstName);
        freshRequest.flush(updated);

        await expect(first).resolves.toEqual(stale);
        await expect(next).resolves.toEqual(updated);
        expect(service.user()).toEqual(updated);
    });

    it('cancels the shared HTTP request once its last subscriber leaves', () => {
        const first = service.getInfoSilently().subscribe();
        const second = service.getInfoSilently().subscribe();
        const pending = httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/info` });
        first.unsubscribe();
        expect(pending.cancelled).toBe(false);
        second.unsubscribe();
        expect(pending.cancelled).toBe(true);

        service.getInfoSilently().subscribe();
        httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/info` }).flush(MOCK_USER);
    });
});

function overviewForUser(user: User): UserProfileOverview {
    return {
        user,
        notificationPreferences: {
            pushNotificationsEnabled: true,
            mealReminderEnabled: false,
            mealReminderMinuteOfDay: 1200,
            weightReminderEnabled: false,
            weightReminderMinuteOfDay: 540,
            weightReminderIsoDayOfWeek: 7,
            fastingPushNotificationsEnabled: false,
            weeklyAnalysisPushEnabled: false,
            socialPushNotificationsEnabled: true,
            fastingCheckInReminderHours: FASTING_CHECK_IN_REMINDER_HOURS,
            fastingCheckInFollowUpReminderHours: FASTING_CHECK_IN_FOLLOW_UP_REMINDER_HOURS,
        },
        webPushSubscriptions: [],
        dietologistRelationship: null,
    };
}

describe('UserService optional profile names', () => {
    it.each([
        { input: null, expected: '' },
        { input: '', expected: '' },
        { input: ' \t ', expected: '' },
        { input: ' Updated ', expected: 'Updated' },
    ])('transmits explicit name edits including clears: $input', ({ input, expected }) => {
        service.update(new UpdateUserDto({ firstName: input, lastName: input })).subscribe();

        const req = httpMock.expectOne(`${BASE_URL}/info`);
        expect(req.request.method).toBe('PATCH');
        expect(JSON.parse(req.request.serializeBody() as string)).toEqual({
            firstName: expected,
            lastName: expected,
        });
        req.flush(MOCK_USER);
    });
});

describe('UserService partial profile updates', () => {
    it.each(['metric', 'imperial'] as const)(
        'updates the %s measurement system without changing unrelated fields',
        async measurementSystem => {
            const pending = firstValueFrom(service.update(new UpdateUserDto({ measurementSystem })));
            const req = httpMock.expectOne(`${BASE_URL}/info`);
            expect(req.request.method).toBe('PATCH');
            expect(req.request.serializeBody()).toBe(JSON.stringify({ measurementSystem }));
            req.flush({ ...MOCK_USER, measurementSystem });
            await expect(pending).resolves.toMatchObject({ measurementSystem });
            expect(service.user()?.measurementSystem).toBe(measurementSystem);
        },
    );

    it('sends only language, omitting names, height, birth date and avatar', async () => {
        const pending = firstValueFrom(service.update(new UpdateUserDto({ language: 'ru' })));

        const req = httpMock.expectOne(`${BASE_URL}/info`);
        expect(req.request.method).toBe('PATCH');
        expect(JSON.parse(req.request.serializeBody() as string)).toEqual({ language: 'ru' });
        req.flush({ ...MOCK_USER, language: 'ru' });
        await expect(pending).resolves.toMatchObject({ language: 'ru' });
        expect(service.user()?.language).toBe('ru');
    });

    it.each([null, UPDATED_PROFILE_HEIGHT_CM])('sends only the explicit height value %s', heightCm => {
        service.update(new UpdateUserDto({ heightCm })).subscribe();

        const req = httpMock.expectOne(`${BASE_URL}/info`);
        expect(req.request.method).toBe('PATCH');
        expect(JSON.parse(req.request.serializeBody() as string)).toEqual({ heightCm });
        req.flush(MOCK_USER);
    });
});

describe('UserService optional birth date', () => {
    it('transmits an explicit clear as null', () => {
        service.update(new UpdateUserDto({ birthDate: null })).subscribe();

        const req = httpMock.expectOne(`${BASE_URL}/info`);
        expect(JSON.parse(req.request.serializeBody() as string)).toEqual({ birthDate: null });
        req.flush(MOCK_USER);
    });

    it('serializes a selected birth date as the UTC calendar day', () => {
        service.update(new UpdateUserDto({ birthDate: '2000-10-02' })).subscribe();

        const req = httpMock.expectOne(`${BASE_URL}/info`);
        expect(JSON.parse(req.request.serializeBody() as string)).toEqual({ birthDate: '2000-10-02T00:00:00.000Z' });
        req.flush(MOCK_USER);
    });
});

describe('UserService optional avatar', () => {
    it.each([null, '', imageSelection(null, null)])('transmits a cleared selection as explicit null fields: %j', profileImage => {
        service.update(new UpdateUserDto({ profileImage })).subscribe();

        const req = httpMock.expectOne(`${BASE_URL}/info`);
        expect(JSON.parse(req.request.serializeBody() as string)).toEqual({ profileImage: null, profileImageAssetId: null });
        req.flush(MOCK_USER);
    });

    it('transmits the selected image URL and asset together', () => {
        const image = imageSelection('https://example.test/avatar.png', 'a596aacf-054e-4c1b-82f9-cd0e464a3e71');
        service.update(new UpdateUserDto({ profileImage: image })).subscribe();

        const req = httpMock.expectOne(`${BASE_URL}/info`);
        expect(JSON.parse(req.request.serializeBody() as string)).toEqual({ profileImage: image.url, profileImageAssetId: image.assetId });
        req.flush(MOCK_USER);
    });
});

describe('UserService password', () => {
    it('should change password', async () => {
        const request: ChangePasswordRequest = { currentPassword: 'old', newPassword: 'new' };

        const pending = firstValueFrom(service.changePassword(request));

        const req = httpMock.expectOne(`${BASE_URL}/password`);
        expect(req.request.method).toBe('PATCH');
        expect(req.request.body).toEqual(request);
        req.flush(null);
        await expect(pending).resolves.toBe(true);
    });

    it('should return false on changePassword error', async () => {
        const request: ChangePasswordRequest = { currentPassword: 'old', newPassword: 'new' };

        const pending = firstValueFrom(service.changePassword(request));

        const req = httpMock.expectOne(`${BASE_URL}/password`);
        req.flush('Server error', { status: HttpStatusCode.BadRequest, statusText: 'Bad Request' });
        await expect(pending).resolves.toBe(false);
    });

    it('should set password and update hasPassword in signal', async () => {
        setCurrentUser({ ...MOCK_USER, hasPassword: false });

        const pending = firstValueFrom(service.setPassword({ newPassword: 'new-secret' }));

        const req = httpMock.expectOne(`${BASE_URL}/password/set`);
        expect(req.request.method).toBe('PATCH');
        expect(req.request.body).toEqual({ newPassword: 'new-secret' });
        req.flush(null);
        await expect(pending).resolves.toBe(true);

        expect(service.user()?.hasPassword).toBe(true);
    });

    it('acknowledges password setup before profile bootstrap without synthesizing a cached user', () => {
        const result = vi.fn();
        service.setPassword({ newPassword: 'test-only-password' }).subscribe(result);
        httpMock.expectOne(`${BASE_URL}/password/set`).flush(null);

        expect(result).toHaveBeenCalledExactlyOnceWith(true);
        expect(service.user()).toBeNull();
    });
});

describe('UserService deletion', () => {
    it('should delete current user and clear signal', async () => {
        setCurrentUser();

        const pending = firstValueFrom(service.deleteCurrentUser());

        const req = httpMock.expectOne(BASE_URL);
        expect(req.request.method).toBe('DELETE');
        req.flush(null);
        await expect(pending).resolves.toBe(true);

        expect(service.user()).toBeNull();
    });
});

describe('UserService goals', () => {
    it('should get user calories', async () => {
        const pending = firstValueFrom(service.getUserCalories());

        const req = httpMock.expectOne(`${BASE_URL}/info`);
        expect(req.request.method).toBe('GET');
        req.flush(MOCK_USER);
        await expect(pending).resolves.toBe(USER_CALORIES);
    });

    it('should get desired weight', async () => {
        const pending = firstValueFrom(service.getDesiredWeight());

        const req = httpMock.expectOne(`${BASE_URL}/desired-weight`);
        expect(req.request.method).toBe('GET');
        req.flush({ desiredWeightKg: DESIRED_WEIGHT });
        await expect(pending).resolves.toBe(DESIRED_WEIGHT);
    });

    it('should update desired weight', async () => {
        const pending = firstValueFrom(service.updateDesiredWeight(UPDATED_DESIRED_WEIGHT, '7'));

        const req = httpMock.expectOne(`${BASE_URL}/desired-weight?expectedRevision=7`);
        expect(req.request.method).toBe('PUT');
        expect(req.request.body).toEqual({ desiredWeightKg: UPDATED_DESIRED_WEIGHT });
        req.flush({ desiredWeightKg: UPDATED_DESIRED_WEIGHT });
        await expect(pending).resolves.toBe(UPDATED_DESIRED_WEIGHT);
    });
});

function setCurrentUser(user: User = MOCK_USER): void {
    service.getInfo().subscribe();
    const req = httpMock.expectOne(`${BASE_URL}/info`);
    req.flush(user);
    expect(service.user()).toEqual(user);
}

describe('UserService dashboard persistence', () => {
    it('saves both layouts and publishes the server user', () => {
        const layout = { web: ['summary', 'weight'], mobile: ['summary', 'hydration'] };
        const user = { ...MOCK_USER, dashboardLayout: { ...layout, setupHintDismissed: true } };
        const next = vi.fn();
        service.updateDashboardLayout(layout).subscribe(next);
        const req = httpMock.expectOne(`${BASE_URL}/info`);
        expect(req.request.method).toBe('PATCH');
        expect(req.request.body).toEqual({ dashboardLayout: layout });
        req.flush(user);
        expect(next).toHaveBeenCalledWith(user);
        expect(service.user()).toEqual(user);
    });

    it('retains the confirmed user when layout save fails', () => {
        service.getInfo().subscribe();
        httpMock.expectOne(`${BASE_URL}/info`).flush(MOCK_USER);
        const next = vi.fn();
        service.updateDashboardLayout({ web: ['summary'], mobile: ['summary'] }).subscribe(next);
        httpMock.expectOne(`${BASE_URL}/info`).flush('offline', { status: 503, statusText: 'Unavailable' });
        expect(next).toHaveBeenCalledWith(null);
        expect(service.user()).toEqual(MOCK_USER);
    });
});

describe('UserService body goal contracts', () => {
    it.each(['weight', 'waist'] as const)('reads %s goal', kind => {
        const waist = kind === 'waist';
        const goal = waist
            ? { revision: '7', desiredWaistCm: 80, startWaistCm: 90, startedAtUtc: '2026-03-01' }
            : { revision: '7', desiredWeightKg: 70, startWeightKg: 80, startedAtUtc: '2026-03-01' };
        const next = vi.fn();
        const request: Observable<unknown> = waist ? service.getWaistGoal() : service.getWeightGoal();
        request.subscribe(next);
        const req = httpMock.expectOne(`${BASE_URL}/desired-${kind}`);
        expect(req.request.method).toBe('GET');
        req.flush(goal);
        expect(next).toHaveBeenCalledWith(goal);
    });

    it.each(['weight', 'waist'] as const)('returns an empty %s goal after read errors', kind => {
        const waist = kind === 'waist';
        const next = vi.fn();
        const request: Observable<unknown> = waist ? service.getWaistGoal() : service.getWeightGoal();
        request.subscribe(next);
        httpMock.expectOne(`${BASE_URL}/desired-${kind}`).flush('offline', { status: 503, statusText: 'Unavailable' });
        expect(next).toHaveBeenCalledWith(
            waist
                ? { desiredWaistCm: null, startWaistCm: null, startedAtUtc: null }
                : { desiredWeightKg: null, startWeightKg: null, startedAtUtc: null },
        );
    });
});

describe('UserService body goal writes', () => {
    it.each(['weight', 'waist'] as const)('does not clear a %s goal without its observed revision', async kind => {
        const request: Observable<unknown> =
            kind === 'waist' ? service.updateWaistGoal(null, undefined) : service.updateWeightGoal(null, undefined);
        await expect(firstValueFrom(request)).rejects.toBeDefined();
    });

    it.each(['weight', 'waist'] as const)('saves and clears %s target using canonical units', kind => {
        const waist = kind === 'waist';
        for (const value of [DESIRED_WEIGHT, null]) {
            const next = vi.fn();
            const request: Observable<unknown> = waist ? service.updateWaistGoal(value, '7') : service.updateWeightGoal(value, '7');
            request.subscribe(next);
            const req = httpMock.expectOne(`${BASE_URL}/desired-${kind}?expectedRevision=7`);
            expect(req.request.method).toBe('PUT');
            expect(req.request.body).toEqual(waist ? { desiredWaistCm: value } : { desiredWeightKg: value });
            const result = waist
                ? { revision: '8', desiredWaistCm: value, startWaistCm: null, startedAtUtc: null }
                : { revision: '8', desiredWeightKg: value, startWeightKg: null, startedAtUtc: null };
            req.flush(result);
            expect(next).toHaveBeenCalledWith(result);
        }
    });

    it.each(['weight', 'waist'] as const)('propagates %s write errors', kind => {
        const waist = kind === 'waist';
        const requests: Array<Observable<unknown>> = [
            waist ? service.updateWaistGoal(DESIRED_WEIGHT, '7') : service.updateWeightGoal(DESIRED_WEIGHT, '7'),
            waist ? service.updateDesiredWaist(DESIRED_WEIGHT, '7') : service.updateDesiredWeight(DESIRED_WEIGHT, '7'),
        ];
        for (const request of requests) {
            const error = vi.fn();
            const next = vi.fn();
            request.subscribe({ error, next });
            httpMock
                .expectOne(`${BASE_URL}/desired-${kind}?expectedRevision=7`)
                .flush('offline', { status: 503, statusText: 'Unavailable' });
            expect(next).not.toHaveBeenCalled();
            expect(error).toHaveBeenCalledWith(expect.objectContaining({ status: 503 }));
        }
    });

    it('reads and clears the scalar waist target', () => {
        const next = vi.fn();
        service.getDesiredWaist().subscribe(next);
        httpMock.expectOne(`${BASE_URL}/desired-waist`).flush({ desiredWaistCm: 80 });
        expect(next).toHaveBeenLastCalledWith(DESIRED_WAIST);
        service.updateDesiredWaist(null, '7').subscribe(next);
        const req = httpMock.expectOne(`${BASE_URL}/desired-waist?expectedRevision=7`);
        expect(req.request.body).toEqual({ desiredWaistCm: null });
        req.flush({ desiredWaistCm: null });
        expect(next).toHaveBeenLastCalledWith(null);
    });
});

describe('UserService overview state', () => {
    it('loads overview user and clears stale user data after an overview error', () => {
        const overview = {
            user: MOCK_USER,
            notificationPreferences: {
                pushNotificationsEnabled: true,
                mealReminderEnabled: false,
                mealReminderMinuteOfDay: 1200,
                weightReminderEnabled: false,
                weightReminderMinuteOfDay: 540,
                weightReminderIsoDayOfWeek: 7,
                fastingPushNotificationsEnabled: false,
                weeklyAnalysisPushEnabled: false,
                socialPushNotificationsEnabled: true,
                fastingCheckInReminderHours: FASTING_CHECK_IN_REMINDER_HOURS,
                fastingCheckInFollowUpReminderHours: FASTING_CHECK_IN_FOLLOW_UP_REMINDER_HOURS,
            },
            webPushSubscriptions: [],
            dietologistRelationship: null,
        };
        const next = vi.fn();
        service.getOverview().subscribe(next);
        httpMock.expectOne(`${BASE_URL}/overview`).flush(overview);
        expect(next).toHaveBeenLastCalledWith(overview);
        expect(service.user()).toEqual(MOCK_USER);
        service.getOverview().subscribe(next);
        httpMock.expectOne(`${BASE_URL}/overview`).flush('offline', { status: 503, statusText: 'Unavailable' });
        expect(next).toHaveBeenLastCalledWith(null);
        expect(service.user()).toBeNull();
    });

    it('clears stale user information when a silent fetch fails', () => {
        service.getInfo().subscribe();
        httpMock.expectOne(`${BASE_URL}/info`).flush(MOCK_USER);
        const next = vi.fn();
        service.getInfoSilently().subscribe(next);
        const req = httpMock.expectOne(`${BASE_URL}/info`);
        expect(req.request.context.get(SKIP_GLOBAL_LOADING)).toBe(true);
        req.flush('offline', { status: 503, statusText: 'Unavailable' });
        expect(next).toHaveBeenCalledWith(null);
        expect(service.user()).toBeNull();
    });
});

describe('UserService privacy', () => {
    it.each(['accepted', 'declined'] as const)('reads the current notice with health consent %s', health => {
        const state = {
            noticeVersion: PRIVACY_NOTICE_VERSION,
            healthAcceptedAtUtc: health === 'accepted' ? '2026-11-02T00:00:00Z' : null,
            healthDeclinedAtUtc: health === 'declined' ? '2026-11-01T00:00:00Z' : null,
            aiAcceptedAtUtc: '2026-11-02T01:00:00Z',
            marketingAcceptedAtUtc: '2026-11-02T02:00:00Z',
            weeklyAnalysisAcceptedAtUtc: '2026-12-27T03:00:00Z',
            weeklyAnalysisNoticeVersion: 'weekly-nutrition-2026-12-27',
            weeklyAnalysisAvailable: true,
            weeklyAnalysisPushAvailable: true,
        };
        const next = vi.fn();
        service.getPrivacy().subscribe(next);
        const request = httpMock.expectOne(`${BASE_URL}/privacy`);
        expect(request.request.method).toBe('GET');
        request.flush(state);
        expect(next).toHaveBeenCalledWith(state);
    });

    it('represents omitted consent timestamps as unaccepted choices', () => {
        const next = vi.fn();
        service.getPrivacy().subscribe(next);
        httpMock.expectOne(`${BASE_URL}/privacy`).flush({ noticeVersion: PRIVACY_NOTICE_VERSION });
        expect(next).toHaveBeenCalledWith({
            noticeVersion: PRIVACY_NOTICE_VERSION,
            healthAcceptedAtUtc: null,
            healthDeclinedAtUtc: null,
            aiAcceptedAtUtc: null,
            marketingAcceptedAtUtc: null,
            weeklyAnalysisAcceptedAtUtc: null,
            weeklyAnalysisNoticeVersion: null,
            weeklyAnalysisAvailable: false,
            weeklyAnalysisPushAvailable: false,
        });
    });

    it('rejects privacy responses without the required notice version', () => {
        const next = vi.fn();
        const error = vi.fn();
        service.getPrivacy().subscribe({ next, error });
        httpMock.expectOne(`${BASE_URL}/privacy`).flush({});
        expect(next).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledWith(expect.any(Error));
    });

    it('keeps the separate AI choice when health consent changes', () => {
        const user = { ...MOCK_USER, aiConsentAcceptedAt: utcInstant('2026-11-02T00:00:00Z') };
        setCurrentUser(user);
        service.updatePrivacy(PrivacyConsentPurpose.HealthTracking, true, PRIVACY_NOTICE_VERSION).subscribe();
        const request = httpMock.expectOne(`${BASE_URL}/privacy`);
        expect(request.request.body).toEqual({
            purpose: 1,
            granted: true,
            noticeVersion: PRIVACY_NOTICE_VERSION,
        });
        request.flush(null);
        expect(service.user()).toEqual(user);
    });
});

describe('UserService consent state', () => {
    it('clears cached AI consent when withdrawn through privacy settings', () => {
        service.getInfo().subscribe();
        httpMock.expectOne(`${BASE_URL}/info`).flush({ ...MOCK_USER, aiConsentAcceptedAt: '2026-11-02T00:00:00Z' });
        service.updatePrivacy(PrivacyConsentPurpose.AiProcessing, false, PRIVACY_NOTICE_VERSION).subscribe();
        httpMock.expectOne(`${BASE_URL}/privacy`).flush(null);
        expect(service.user()?.aiConsentAcceptedAt).toBeNull();
    });
    it.each([false, true])('accepts and revokes consent with cached user=%s', cached => {
        if (cached) {
            service.getInfo().subscribe();
            httpMock.expectOne(`${BASE_URL}/info`).flush(MOCK_USER);
        }
        service.acceptAiConsent().subscribe();
        const accept = httpMock.expectOne(`${BASE_URL}/privacy`);
        expect(accept.request.method).toBe('PUT');
        expect(accept.request.body).toEqual({ purpose: 2, granted: true, noticeVersion: '2026-11-02' });
        accept.flush(null);
        if (cached) {
            expect(service.user()?.aiConsentAcceptedAt).toEqual(expect.any(String));
        } else {
            expect(service.user()).toBeNull();
        }
        service.revokeAiConsent().subscribe();
        const revoke = httpMock.expectOne(`${BASE_URL}/ai-consent`);
        expect(revoke.request.method).toBe('DELETE');
        revoke.flush(null);
        if (cached) {
            expect(service.user()?.aiConsentAcceptedAt).toBeNull();
        } else {
            expect(service.user()).toBeNull();
        }
    });

    it.each(['accept', 'revoke'] as const)('does not change consent when %s fails', action => {
        service.getInfo().subscribe();
        httpMock.expectOne(`${BASE_URL}/info`).flush(MOCK_USER);
        const error = vi.fn();
        const next = vi.fn();
        (action === 'accept' ? service.acceptAiConsent() : service.revokeAiConsent()).subscribe({ next, error });
        httpMock
            .expectOne(`${BASE_URL}/${action === 'accept' ? 'privacy' : 'ai-consent'}`)
            .flush('offline', { status: 503, statusText: 'Unavailable' });
        expect(next).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledWith(expect.objectContaining({ status: 503 }));
        expect(service.user()).toEqual(MOCK_USER);
    });
});

describe('UserService failure contracts', () => {
    it.each([
        { method: 'update', endpoint: 'info', fallback: null },
        { method: 'updateAppearance', endpoint: 'preferences/appearance', fallback: null },
        { method: 'deleteCurrentUser', endpoint: '', fallback: false },
        { method: 'setPassword', endpoint: 'password/set', fallback: false },
        { method: 'getDesiredWeight', endpoint: 'desired-weight', fallback: null },
        { method: 'getDesiredWaist', endpoint: 'desired-waist', fallback: null },
    ] as const)('returns the documented fallback for $method and retains confirmed user', ({ method, endpoint, fallback }) => {
        service.getInfo().subscribe();
        httpMock.expectOne(`${BASE_URL}/info`).flush(MOCK_USER);
        let request: Observable<unknown>;
        switch (method) {
            case 'update': {
                request = service.update(new UpdateUserDto({}));
                break;
            }
            case 'updateAppearance': {
                request = service.updateAppearance(new UpdateUserAppearanceDto({}));
                break;
            }
            case 'setPassword': {
                request = service.setPassword({ newPassword: 'test-only-password' });
                break;
            }
            case 'deleteCurrentUser':
            case 'getDesiredWeight':
            case 'getDesiredWaist': {
                request = service[method]();
            }
        }
        const next = vi.fn();
        request.subscribe(next);
        httpMock
            .expectOne(endpoint.length > 0 ? `${BASE_URL}/${endpoint}` : BASE_URL)
            .flush('offline', { status: 503, statusText: 'Unavailable' });
        expect(next).toHaveBeenCalledWith(fallback);
        expect(service.user()).toEqual(MOCK_USER);
    });
});

describe('UserService paged goal history', () => {
    it.each(['weight', 'waist'] as const)('loads the first %s history page without a cursor', metric => {
        const response = { items: [], nextCursor: 'next' };
        const received = vi.fn();
        const request: Observable<unknown> = metric === 'weight' ? service.getWeightGoalHistoryPage() : service.getWaistGoalHistoryPage();
        request.subscribe(received);
        const http = httpMock.expectOne(`${BASE_URL}/${metric}-goals/page`);
        expect(http.request.method).toBe('GET');
        expect(http.request.params.has('cursor')).toBe(false);
        expect(http.request.context.get(SKIP_GLOBAL_LOADING)).toBe(true);
        http.flush(response);
        expect(received).toHaveBeenCalledWith(response);
    });
    it.each(['weight', 'waist'] as const)('preserves the opaque %s cursor and propagates errors for retry', metric => {
        const cursor = 'opaque+/=';
        const failed = vi.fn();
        const received = vi.fn();
        const request: Observable<unknown> =
            metric === 'weight' ? service.getWeightGoalHistoryPage(cursor) : service.getWaistGoalHistoryPage(cursor);
        request.subscribe({ next: received, error: failed });
        const http = httpMock.expectOne(req => req.url === `${BASE_URL}/${metric}-goals/page`);
        expect(http.request.params.get('cursor')).toBe(cursor);
        http.flush('offline', { status: HttpStatusCode.ServiceUnavailable, statusText: 'Unavailable' });
        expect(failed).toHaveBeenCalledOnce();
        expect(received).not.toHaveBeenCalled();
    });
});

describe('UserService restored account settings', () => {
    it('leaves activity unset on a new account until the user explicitly selects it', () => {
        const wire: UserHttpResponse = { ...MOCK_USER, activityLevel: null };
        service.getInfo().subscribe();
        httpMock.expectOne(`${BASE_URL}/info`).flush(wire);

        expect(service.user()?.id).toBe(MOCK_USER.id);
        expect(service.user()?.activityLevel).toBeUndefined();
    });

    it('normalizes a stored activity level and nullable dashboard preferences on sign in', () => {
        const wire: UserHttpResponse = {
            ...MOCK_USER,
            email: null,
            activityLevel: 'Moderate',
            dashboardLayout: { web: null, mobile: null, setupHintDismissed: null },
        };
        service.getInfo().subscribe();
        httpMock.expectOne(`${BASE_URL}/info`).flush(wire);

        expect(service.user()).toMatchObject({
            id: MOCK_USER.id,
            email: null,
            activityLevel: 'MODERATE',
            dashboardLayout: { web: undefined, mobile: undefined, setupHintDismissed: undefined },
        });
    });

    it('recovers from a profile response with an unsupported activity level on the next request', () => {
        service.getInfo().subscribe();
        httpMock.expectOne(`${BASE_URL}/info`).flush(MOCK_USER);

        const received = vi.fn();
        service.getInfo().subscribe(received);
        const malformed: UserHttpResponse = { ...MOCK_USER, activityLevel: 'unknown-legacy-level' };
        httpMock.expectOne(`${BASE_URL}/info`).flush(malformed);
        expect(received).toHaveBeenLastCalledWith(null);
        expect(service.user()).toBeNull();

        const updated: UserHttpResponse = { ...MOCK_USER, activityLevel: 'Light' };
        service.getInfo().subscribe(received);
        httpMock.expectOne(`${BASE_URL}/info`).flush(updated);
        expect(received).toHaveBeenLastCalledWith(expect.objectContaining({ id: MOCK_USER.id, activityLevel: 'LIGHT' }));
        expect(service.user()?.activityLevel).toBe('LIGHT');
    });

    it('records user activity without a global loading indicator or changing the confirmed profile', () => {
        service.getInfo().subscribe();
        httpMock.expectOne(`${BASE_URL}/info`).flush(MOCK_USER);
        const completed = vi.fn();

        service.recordActivity().subscribe({ complete: completed });
        const request = httpMock.expectOne({ method: 'POST', url: `${BASE_URL}/activity` });
        expect(request.request.context.get(SKIP_GLOBAL_LOADING)).toBe(true);
        expect(request.request.body).toBeNull();
        request.flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });

        expect(completed).toHaveBeenCalledTimes(1);
        expect(service.user()).toEqual(MOCK_USER);
    });
});

describe('UserService persisted goal rows', () => {
    it('continues weight history with its opaque cursor and maps an active goal with no end data', () => {
        const cursor = '2026-07-24+weight/next=';
        const row = {
            id: 'weight-goal',
            targetWeightKg: 70,
            startWeightKg: 76,
            startedAtUtc: '2026-07-24T09:25:00Z',
            status: 'Active',
        };
        const response: WeightGoalHistoryPageHttpResponse = { items: [row] };
        const received = vi.fn();
        service.getWeightGoalHistoryPage(cursor).subscribe(received);
        const request = httpMock.expectOne(candidate => candidate.url === `${BASE_URL}/weight-goals/page`);
        expect(request.request.params.get('cursor')).toBe(cursor);
        request.flush(response);

        expect(received).toHaveBeenCalledExactlyOnceWith({
            nextCursor: null,
            items: [{ ...row, endWeightKg: null, endedAtUtc: null }],
        });
    });

    it('retains the end measurement and exact timestamp for a replaced waist goal', () => {
        const row = {
            id: 'waist-goal',
            targetWaistCm: 79,
            startWaistCm: 88,
            endWaistCm: 83,
            startedAtUtc: '2026-06-02T16:30:00Z',
            endedAtUtc: '2026-07-09T14:15:00+03:00',
            status: 'Replaced',
        };
        const response: WaistGoalHistoryPageHttpResponse = { items: [row], nextCursor: null };
        const received = vi.fn();
        service.getWaistGoalHistoryPage().subscribe(received);
        httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/waist-goals/page` }).flush(response);

        expect(received).toHaveBeenCalledExactlyOnceWith(response);
    });

    it('shows an active waist goal without inventing a completion timestamp or measurement', async () => {
        const row = {
            id: 'active-waist',
            targetWaistCm: 79,
            startWaistCm: 88,
            startedAtUtc: '2026-07-24T09:25:00Z',
            status: 'Active',
        };
        const pending = firstValueFrom(service.getWaistGoalHistoryPage());
        httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/waist-goals/page` }).flush({ items: [row] });

        await expect(pending).resolves.toEqual({ nextCursor: null, items: [{ ...row, endWaistCm: null, endedAtUtc: null }] });
    });
});

describe('UserService unset targets in older successful responses', () => {
    it('returns no calorie target for a saved profile without calories', async () => {
        const pending = firstValueFrom(service.getUserCalories());
        httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/info` }).flush({ ...MOCK_USER, calories: undefined });

        await expect(pending).resolves.toBeNull();
        expect(service.user()?.id).toBe(MOCK_USER.id);
    });

    it.each(['weight', 'waist'] as const)('returns no desired %s for a successful response that omits the target', async kind => {
        const pending = firstValueFrom(kind === 'weight' ? service.getDesiredWeight() : service.getDesiredWaist());
        httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/desired-${kind}` }).flush({ startedAtUtc: null });

        await expect(pending).resolves.toBeNull();
    });

    it('clears the desired weight when an older server acknowledges the update without a target field', async () => {
        const pending = firstValueFrom(service.updateDesiredWeight(null, '7'));
        const request = httpMock.expectOne({ method: 'PUT', url: `${BASE_URL}/desired-weight?expectedRevision=7` });
        expect(request.request.body).toEqual({ desiredWeightKg: null });
        request.flush({});

        await expect(pending).resolves.toBeNull();
    });
});

it('does not activate global loading for an invitation privacy read', () => {
    service.getPrivacy(true).subscribe();
    const request = httpMock.expectOne(`${BASE_URL}/privacy`);
    expect(request.request.context.get(SKIP_GLOBAL_LOADING)).toBe(true);
    request.flush({ noticeVersion: PRIVACY_NOTICE_VERSION });
});
it('preserves an external profile URL without sending an empty asset id', () => {
    const url = 'https://example.test/avatar.png';
    expect(JSON.parse(JSON.stringify(new UpdateUserDto({ profileImage: { url, assetId: null } })))).toEqual({ profileImage: url });
});
