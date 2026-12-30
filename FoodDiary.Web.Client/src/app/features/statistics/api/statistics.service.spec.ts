import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { environment } from '../../../../environments/environment';
import type { AggregatedStatistics } from '../models/statistics.data';
import { StatisticsService } from './statistics.service';

const BASE_URL = environment.apiUrls.statistics;
const SERVICE_URL = BASE_URL;
const SUMMARY_URL = `${BASE_URL}/summary`;
const QUANTIZATION_DAYS = 7;
const RESPONSE: AggregatedStatistics[] = [
    {
        dateFrom: new Date('2026-05-01T00:00:00.000Z'),
        dateTo: new Date('2026-05-07T23:59:59.999Z'),
        totalCalories: 1800,
        averageProteins: 120,
        averageFats: 70,
        averageCarbs: 160,
        averageFiber: 20,
        totalProteins: 120,
        totalFats: 70,
        totalCarbs: 160,
        totalFiber: 20,
        hasIncompleteCaloriesOrMacros: true,
    },
];

let service: StatisticsService;
let httpMock: HttpTestingController;

beforeEach(() => {
    TestBed.configureTestingModule({
        providers: [StatisticsService, provideHttpClient(), provideHttpClientTesting()],
    });

    service = TestBed.inject(StatisticsService);
    httpMock = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    httpMock.verify();
});

describe('StatisticsService', () => {
    it('queries aggregated statistics with ISO date params', async () => {
        const dateFrom = new Date('2026-05-01T00:00:00.000Z');
        const dateTo = new Date('2026-05-07T23:59:59.999Z');

        const pending = firstValueFrom(service.getAggregatedStatistics({ dateFrom, dateTo, quantizationDays: QUANTIZATION_DAYS }));

        const req = httpMock.expectOne(request => request.url === SERVICE_URL);
        expect(req.request.method).toBe('GET');
        expect(req.request.params.get('dateFrom')).toBe(dateFrom.toISOString());
        expect(req.request.params.get('dateTo')).toBe(dateTo.toISOString());
        expect(req.request.params.get('quantizationDays')).toBe(String(QUANTIZATION_DAYS));
        req.flush(RESPONSE);
        await expect(pending).resolves.toEqual(RESPONSE);
    });

    it('normalizes string date params to ISO strings', () => {
        service
            .getAggregatedStatistics({
                dateFrom: '2026-05-01',
                dateTo: '2026-05-07',
            })
            .subscribe();

        const req = httpMock.expectOne(request => request.url === SERVICE_URL);
        expect(req.request.params.get('dateFrom')).toBe(new Date('2026-05-01').toISOString());
        expect(req.request.params.get('dateTo')).toBe(new Date('2026-05-07').toISOString());
        req.flush([]);
    });
});

describe('StatisticsService summaries', () => {
    it('requests a single daily snapshot and preserves missing goals and zero intake', async () => {
        const pending = firstValueFrom(
            service.getSummary({
                dateFrom: '2026-05-01T04:00:00Z',
                dateTo: '2026-05-02T03:59:59.999Z',
                bodyDateFrom: '2026-05-01',
                bodyDateTo: '2026-05-01',
                quantizationDays: 1,
                timeZoneId: 'America/New_York',
            }),
        );
        const req = httpMock.expectOne(request => request.url === SUMMARY_URL);
        expect(req.request.params.get('bodyDateFrom')).toBe('2026-05-01');
        expect(req.request.params.get('timeZoneId')).toBe('America/New_York');
        expect(req.request.params.get('dateFrom')).toBe('2026-05-01T04:00:00.000Z');
        expect(req.request.params.get('quantizationDays')).toBe('1');
        const meal = { type: 'Other', calories: 0, mealCount: 1, proteins: 0, carbs: 0, fats: 0, fiber: 0 };
        const volume = 250;
        const day = { date: '2026-05-01', waterMl: volume, waterByTimeMl: [volume, 0, 0, 0, 0], meals: [meal] };
        req.flush({ nutrition: RESPONSE, weight: [], waist: [], days: [day] });
        await expect(pending).resolves.toMatchObject({ nutrition: RESPONSE, days: [{ ...day, calorieGoal: null, waterGoalMl: null }] });
    });
    it('rejects malformed detail rather than rendering a partial breakdown', async () => {
        const pending = firstValueFrom(service.getSummary({ dateFrom: '2026-05-01', dateTo: '2026-05-02' }));
        httpMock
            .expectOne(request => request.url === SUMMARY_URL)
            .flush({ nutrition: [], weight: [], waist: [], days: [{ date: '2026-05-01', meals: [{}], waterByTimeMl: [] }] });
        await expect(pending).rejects.toThrow();
    });
});
