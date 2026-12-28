import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../../environments/environment';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import type { WeeklyCheckInData, WeeklyFoodDay } from '../models/weekly-check-in.data';
import { WeeklyCheckInService } from './weekly-check-in.service';

const BASE_URL = environment.apiUrls.weeklyCheckIn;
const DAYS: WeeklyFoodDay[] = [
    {
        date: calendarDate('2026-08-10'),
        mealCount: 5,
        calories: 1750,
        breakfastCalories: 400,
        lunchCalories: 650,
        dinnerCalories: 500,
        snackCalories: 150,
        otherCalories: 50,
    },
    {
        date: calendarDate('2026-08-11'),
        mealCount: 0,
        calories: 0,
        breakfastCalories: 0,
        lunchCalories: 0,
        dinnerCalories: 0,
        snackCalories: 0,
        otherCalories: 0,
    },
];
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
    it('preserves the legacy averages when the API omits recorded-day averages', async () => {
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

    it('loads recorded-day averages, water coverage and the dated meal breakdown in the profile zone', async () => {
        const weekStart = calendarDate('2026-08-10');
        const zone = 'Pacific/Auckland';
        const pending = firstValueFrom(service.getData(weekStart, zone));
        const request = httpMock.expectOne(req => req.url === BASE_URL && req.params.get('weekStart') === weekStart);
        expect(request.request.params.get('timeZoneId')).toBe(zone);
        request.flush({
            ...MOCK_DATA,
            thisWeek: {
                ...MOCK_DATA.thisWeek,
                days: DAYS,
                mealsLogged: 5,
                daysLogged: 1,
                hydrationDaysLogged: 2,
                totalCalories: 1750,
                totalHydrationMl: 3000,
                avgLoggedCalories: 1750,
                avgLoggedProteins: 95,
                avgLoggedFats: 65,
                avgLoggedCarbs: 196,
                avgLoggedHydrationMl: 1500,
            },
            lastWeek: { ...MOCK_DATA.lastWeek, avgLoggedCalories: 2500, avgLoggedProteins: 0 },
        });

        await expect(pending).resolves.toMatchObject({
            thisWeek: {
                days: DAYS,
                daysLogged: 1,
                hydrationDaysLogged: 2,
                avgDailyCalories: 1750,
                avgProteins: 95,
                avgFats: 65,
                avgCarbs: 196,
                avgDailyHydrationMl: 1500,
            },
            lastWeek: { avgDailyCalories: 2500, avgProteins: 0 },
        });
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
