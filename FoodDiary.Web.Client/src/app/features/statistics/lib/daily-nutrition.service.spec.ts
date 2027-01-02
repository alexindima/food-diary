import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { StatisticsService } from '../api/statistics.service';
import { DailyNutritionService } from './daily-nutrition.service';

const day = new Date('2026-03-29T00:00:00');
const zone = 'Europe/Berlin';
const goals = { date: '2026-03-29', calorieGoal: 2000, proteinGoal: 135, fatGoal: 70, carbGoal: 190 };
const empty = { totalCalories: 0, totalProteins: 0, totalFats: 0, totalCarbs: 0 };

describe('DailyNutritionService', () => {
    it('distinguishes incomplete saved meals from actual zeroes and missing goals', async () => {
        const getSummary = vi
            .fn()
            .mockReturnValueOnce(of({ days: [goals], nutrition: [{ ...empty, totalCalories: 500, hasIncompleteCaloriesOrMacros: true }] }))
            .mockReturnValueOnce(of({ days: [goals], nutrition: [{ ...empty, hasIncompleteCaloriesOrMacros: false }] }));
        TestBed.configureTestingModule({ providers: [{ provide: StatisticsService, useValue: { getSummary } }] });
        const service = TestBed.inject(DailyNutritionService);
        await expect(firstValueFrom(service.remaining(day, zone))).resolves.toBe('incomplete');
        await expect(firstValueFrom(service.remaining(day, zone))).resolves.toMatchObject({
            calories: 2000,
            protein: 135,
            fat: 70,
            carbs: 190,
        });
    });

    it('requests a single profile day across the DST boundary and subtracts only its recorded totals', async () => {
        const getSummary = vi.fn().mockReturnValue(
            of({
                days: [goals],
                nutrition: [{ totalCalories: 1750, totalProteins: 120, totalFats: 74, totalCarbs: 129 }],
            }),
        );
        TestBed.configureTestingModule({ providers: [{ provide: StatisticsService, useValue: { getSummary } }] });
        const result = await firstValueFrom(TestBed.inject(DailyNutritionService).remaining(day, zone));
        expect(result).toEqual({
            calorieGoal: 2000,
            goals: { calories: 2000, proteins: 135, fats: 70, carbs: 190 },
            calories: 250,
            protein: 15,
            fat: -4,
            carbs: 61,
        });
        expect(getSummary).toHaveBeenCalledWith(
            expect.objectContaining({
                timeZoneId: zone,
                dateFrom: new Date('2026-03-28T23:00:00Z'),
                dateTo: new Date('2026-03-29T21:59:59.999Z'),
                includeBodyMetrics: false,
            }),
            expect.anything(),
        );
    });
});

describe('DailyNutritionService goals', () => {
    it('retains a previous excess for all four values', async () => {
        const nutrition = [{ totalCalories: 2100, totalProteins: 141, totalFats: 80, totalCarbs: 194.5 }];
        const getSummary = vi.fn().mockReturnValue(of({ days: [goals], nutrition }));
        TestBed.configureTestingModule({ providers: [{ provide: StatisticsService, useValue: { getSummary } }] });
        const service = TestBed.inject(DailyNutritionService);
        await expect(firstValueFrom(service.remaining(day, zone))).resolves.toEqual({
            calorieGoal: 2000,
            goals: { calories: 2000, proteins: 135, fats: 70, carbs: 190 },
            calories: -100,
            protein: -6,
            fat: -10,
            carbs: -4.5,
        });
    });

    it('distinguishes a scheduled zero on a day without meals from missing goals and a missing snapshot', async () => {
        const getSummary = vi
            .fn()
            .mockReturnValueOnce(of({ days: [{ ...goals, calorieGoal: 0 }], nutrition: [empty] }))
            .mockReturnValueOnce(of({ days: [{ ...goals, calorieGoal: null }], nutrition: [empty] }))
            .mockReturnValueOnce(of({ days: [{ ...goals, fatGoal: 0 }], nutrition: [empty] }))
            .mockReturnValueOnce(of({ days: [{ ...goals, fatGoal: null }], nutrition: [empty] }))
            .mockReturnValueOnce(of({ days: [], nutrition: [] }));
        TestBed.configureTestingModule({ providers: [{ provide: StatisticsService, useValue: { getSummary } }] });
        const service = TestBed.inject(DailyNutritionService);
        await expect(firstValueFrom(service.remaining(day, zone))).resolves.toEqual({
            calorieGoal: 0,
            goals: { calories: 0, proteins: 135, fats: 70, carbs: 190 },
            calories: 0,
            protein: 135,
            fat: 70,
            carbs: 190,
        });
        await expect(firstValueFrom(service.remaining(day, zone))).resolves.toBeNull();
        await expect(firstValueFrom(service.remaining(day, zone))).resolves.toEqual({
            calorieGoal: 2000,
            goals: { calories: 2000, proteins: 135, fats: 0, carbs: 190 },
            calories: 2000,
            protein: 135,
            fat: 0,
            carbs: 190,
        });
        await expect(firstValueFrom(service.remaining(day, zone))).resolves.toBeNull();
        await expect(firstValueFrom(service.remaining(day, zone))).rejects.toThrow('Daily nutrition summary unavailable');
    });
});
