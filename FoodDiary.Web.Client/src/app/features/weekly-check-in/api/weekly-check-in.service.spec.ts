import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../../environments/environment';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import type { WeeklyCheckInData } from '../models/weekly-check-in.data';
import { WeeklyCheckInService } from './weekly-check-in.service';

const BASE_URL = environment.apiUrls.weeklyCheckIn;
const MOCK_DATA: WeeklyCheckInData = {
    thisWeek: {
        totalCalories: 14000,
        avgDailyCalories: 2000,
        avgProteins: 110,
        avgFats: 70,
        avgCarbs: 210,
        mealsLogged: 21,
        daysLogged: 7,
        weightStart: 74,
        weightEnd: 73.5,
        waistStart: 82,
        waistEnd: 81,
        totalHydrationMl: 14000,
        avgDailyHydrationMl: 2000,
    },
    lastWeek: {
        totalCalories: 15000,
        avgDailyCalories: 2142,
        avgProteins: 100,
        avgFats: 75,
        avgCarbs: 230,
        mealsLogged: 18,
        daysLogged: 6,
        weightStart: 75,
        weightEnd: 74,
        waistStart: 83,
        waistEnd: 82,
        totalHydrationMl: 12000,
        avgDailyHydrationMl: 1714,
    },
    trends: {
        calorieChange: -142,
        proteinChange: 10,
        fatChange: -5,
        carbChange: -20,
        weightChange: -0.5,
        waistChange: -1,
        hydrationChange: 286,
        mealsLoggedChange: 3,
    },
    suggestions: ['ADD_PROTEIN'],
};

let service: WeeklyCheckInService;
let httpMock: HttpTestingController;

beforeEach(() => {
    TestBed.configureTestingModule({
        providers: [WeeklyCheckInService, provideHttpClient(), provideHttpClientTesting()],
    });

    service = TestBed.inject(WeeklyCheckInService);
    httpMock = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    httpMock.verify();
});

describe('WeeklyCheckInService', () => {
    it('gets weekly check-in data', async () => {
        const pending = firstValueFrom(service.getData(calendarDate('2026-08-10')));

        const req = httpMock.expectOne(
            request =>
                request.url === BASE_URL &&
                request.params.get('weekStart') === '2026-08-10' &&
                request.params.get('timeZoneId') === new Intl.DateTimeFormat().resolvedOptions().timeZone,
        );
        expect(req.request.method).toBe('GET');
        req.flush(MOCK_DATA);
        await expect(pending).resolves.toEqual(MOCK_DATA);
    });

    it('propagates load failure instead of inventing an empty report and supports retry', () => {
        const next = vi.fn();
        const error = vi.fn();
        service.getData(calendarDate('2026-08-10')).subscribe({ next, error });

        const req = httpMock.expectOne(
            request =>
                request.url === BASE_URL &&
                request.params.get('weekStart') === '2026-08-10' &&
                request.params.get('timeZoneId') === new Intl.DateTimeFormat().resolvedOptions().timeZone,
        );
        req.flush('Server error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        expect(next).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledWith(expect.objectContaining({ status: HttpStatusCode.InternalServerError }));

        service.getData(calendarDate('2026-08-10')).subscribe(next);
        httpMock
            .expectOne(
                request =>
                    request.url === BASE_URL &&
                    request.params.get('weekStart') === '2026-08-10' &&
                    request.params.get('timeZoneId') === new Intl.DateTimeFormat().resolvedOptions().timeZone,
            )
            .flush(MOCK_DATA);
        expect(next).toHaveBeenCalledExactlyOnceWith(MOCK_DATA);
    });
});
