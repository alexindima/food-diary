import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../../environments/environment';
import { UserService } from '../../../shared/api/user.service';
import type { GoalsResponse, UpdateGoalsRequest } from '../../../shared/models/goals.data';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { User } from '../../../shared/models/user.data';
import { GoalsService } from './goals.service';

const UPDATED_CALORIE_TARGET = 2500;
const MOCK_USER: User = {
    id: entityId<'user'>('user-1'),
    email: null,
    hasPassword: true,
    isActive: true,
    isEmailConfirmed: true,
    pushNotificationsEnabled: true,
    fastingPushNotificationsEnabled: false,
    socialPushNotificationsEnabled: false,
    fastingCheckInReminderHours: 12,
    fastingCheckInFollowUpReminderHours: 20,
};

let service: GoalsService;
let httpMock: HttpTestingController;
const baseUrl = environment.apiUrls.goals;

beforeEach(() => {
    TestBed.configureTestingModule({
        providers: [GoalsService, provideHttpClient(), provideHttpClientTesting()],
    });

    service = TestBed.inject(GoalsService);
    httpMock = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    httpMock.verify();
});

describe('GoalsService', () => {
    it('should get goals', async () => {
        const mockGoals: GoalsResponse = {
            dailyCalorieTarget: 2000,
            proteinTarget: 150,
            revision: '2',
            calorieCyclingEnabled: false,
        };

        const pending = firstValueFrom(service.getGoals());

        const req = httpMock.expectOne(baseUrl);
        expect(req.request.method).toBe('GET');
        req.flush(mockGoals);
        await expect(pending).resolves.toEqual(mockGoals);
    });

    it('should return null on getGoals error', async () => {
        const pending = firstValueFrom(service.getGoals());

        const req = httpMock.expectOne(baseUrl);
        req.flush('Server error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        await expect(pending).resolves.toBeNull();
    });

    it('should rethrow strict getGoals errors', () => {
        const errorSpy = vi.fn();

        service.getGoalsStrict().subscribe({ error: errorSpy });

        const req = httpMock.expectOne(baseUrl);
        req.flush('Server error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });

        expect(errorSpy).toHaveBeenCalledTimes(1);
    });

    it('updates goals and refreshes profile separately from a pending pre-save read', () => {
        const request: UpdateGoalsRequest = {
            dailyCalorieTarget: 2500,
            proteinTarget: 180,
        };
        const mockResponse: GoalsResponse = {
            dailyCalorieTarget: 2500,
            proteinTarget: 180,
            revision: '2',
            calorieCyclingEnabled: false,
        };

        const users = TestBed.inject(UserService);
        users.getInfoSilently().subscribe();
        const userInfoUrl = `${environment.apiUrls.users}/info`;
        const preSaveProfile = httpMock.expectOne({ method: 'GET', url: userInfoUrl });
        const saved = vi.fn();
        service.updateGoals({ ...request, expectedRevision: '1' }).subscribe(saved);

        const req = httpMock.expectOne(`${baseUrl}?expectedRevision=1`);
        expect(req.request.method).toBe('PATCH');
        expect(req.request.body).toEqual(request);
        req.flush(mockResponse);
        expect(saved).not.toHaveBeenCalled();
        const profile = httpMock.expectOne({ method: 'GET', url: userInfoUrl });
        profile.flush({ ...MOCK_USER, dailyCalorieTarget: 2500, calories: 2500 });
        expect(saved).toHaveBeenCalledExactlyOnceWith(mockResponse);
        preSaveProfile.flush(MOCK_USER);
        expect(saved).toHaveBeenCalledOnce();
        expect(users.user()?.dailyCalorieTarget).toBe(UPDATED_CALORIE_TARGET);
        expect(users.user()?.calories).toBe(UPDATED_CALORIE_TARGET);
    });

    it('should return null on updateGoals error', async () => {
        const request: UpdateGoalsRequest = { dailyCalorieTarget: 2500 };

        const pending = firstValueFrom(service.updateGoals({ ...request, expectedRevision: '1' }));

        const req = httpMock.expectOne(`${baseUrl}?expectedRevision=1`);
        req.flush('Server error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        await expect(pending).resolves.toBeNull();
    });
});

describe('GoalsService atomic body targets', () => {
    it('keeps the confirmed revision when refreshing the profile fails', async () => {
        const saved = { dailyCalorieTarget: UPDATED_CALORIE_TARGET, revision: '2', calorieCyclingEnabled: false };
        const profile = vi
            .spyOn(TestBed.inject(UserService), 'getInfoSilently')
            .mockReturnValueOnce(throwError(() => new Error('unavailable')));
        const updated = firstValueFrom(service.updateGoalsStrict({ dailyCalorieTarget: UPDATED_CALORIE_TARGET, expectedRevision: '1' }));
        httpMock.expectOne(`${baseUrl}?expectedRevision=1`).flush(saved);
        expect(profile).toHaveBeenCalledExactlyOnceWith({ fresh: true });
        expect(await updated).toEqual(saved);
    });

    it('sends both explicit clears once with the version that was displayed', () => {
        const cleared = { desiredWeightKg: null, desiredWaistCm: null };
        const saved = { ...cleared, revision: '2', calorieCyclingEnabled: false };
        const next = vi.fn();
        service.updateGoals({ ...cleared, expectedRevision: '1' }).subscribe(next);
        const write = httpMock.expectOne({ method: 'PATCH', url: `${baseUrl}?expectedRevision=1` });
        expect(write.request.body).toEqual(cleared);
        write.flush(saved);
        expect(next).not.toHaveBeenCalled();
        httpMock.expectOne(`${environment.apiUrls.users}/info`).flush(MOCK_USER);
        expect(next).toHaveBeenCalledExactlyOnceWith(saved);
    });

    it('does not supply a missing revision by re-reading a newer plan', async () => {
        await expect(firstValueFrom(service.updateGoals({ desiredWeightKg: null }))).resolves.toBeNull();
    });

    it('returns failure on conflict without clearing either replacement goal', async () => {
        const pending = firstValueFrom(service.updateGoals({ desiredWeightKg: null, desiredWaistCm: null, expectedRevision: '1' }));
        httpMock.expectOne(`${baseUrl}?expectedRevision=1`).flush('Changed', { status: HttpStatusCode.Conflict, statusText: 'Conflict' });
        await expect(pending).resolves.toBeNull();
    });

    it('requires a revision when loading goals for editing', async () => {
        const pending = firstValueFrom(service.getGoalsStrict());
        httpMock.expectOne(baseUrl).flush({ calorieCyclingEnabled: true });
        await expect(pending).rejects.toBeDefined();
    });
});
