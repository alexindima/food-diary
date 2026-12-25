import { HttpErrorResponse, HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { environment } from '../../../../environments/environment';
import type { GamificationData } from '../models/gamification.data';
import { GamificationService } from './gamification.service';

const BASE_URL = environment.apiUrls.gamification;
const MOCK_DATA: GamificationData = {
    currentStreak: 4,
    longestStreak: 10,
    totalMealsLogged: 38,
    healthScore: 76,
    weeklyAdherence: 1,
    weeklyGoalProgress: { metDays: 1, goalDays: 1 },
    badges: [{ key: 'streak_3', category: 'streak', threshold: 3, isEarned: true, metric: 'LongestStreak', progress: 3 }],
};

describe('GamificationService', () => {
    let service: GamificationService;
    let httpMock: HttpTestingController;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                GamificationService,
                { provide: TranslateService, useValue: { getCurrentLang: (): string => 'ru' } },
                provideHttpClient(),
                provideHttpClientTesting(),
            ],
        });

        service = TestBed.inject(GamificationService);
        httpMock = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        httpMock.verify();
    });

    it('gets gamification data', async () => {
        const pending = firstValueFrom(service.getData());

        const req = httpMock.expectOne(
            request =>
                request.url === BASE_URL && request.params.get('timeZoneId') === new Intl.DateTimeFormat().resolvedOptions().timeZone,
        );
        expect(req.request.method).toBe('GET');
        expect(req.request.headers.get('Accept-Language')).toBe('ru');
        req.flush(MOCK_DATA);
        await expect(pending).resolves.toEqual(MOCK_DATA);
    });

    it('propagates request errors instead of inventing empty achievements', async () => {
        const pending = firstValueFrom(service.getData());

        const req = httpMock.expectOne(
            request =>
                request.url === BASE_URL && request.params.get('timeZoneId') === new Intl.DateTimeFormat().resolvedOptions().timeZone,
        );
        req.flush('Server error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        await expect(pending).rejects.toBeInstanceOf(HttpErrorResponse);
        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.InternalServerError });
    });
});
