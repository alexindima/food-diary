import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { utcInstant } from '../../models/semantics/date-value';
import { entityId } from '../../models/semantics/entity-id';
import { dashboardSnapshotFromSdk } from './dashboard-sdk.mapper';
import type { DashboardSnapshotHttpResponse } from './generated/model/dashboard-snapshot-http-response';

describe('Dashboard SDK snapshots', () => {
    it('keeps completed fasting instants and represents missing comparison proteins as unavailable', () => {
        const recentCompletedFasts = [{ startedAtUtc: '2026-10-27T19:00:00Z', endedAtUtc: '2026-10-28T09:00:00Z' }];
        const summary = dashboardSnapshotFromSdk({
            ...waterSnapshot(),
            recentCompletedFasts,
            comparison: { previousFrom: '2026-10-27', previousTo: '2026-10-27', days: [], currentMetrics: {}, previousMetrics: {} },
        });
        expect(summary.recentCompletedFasts).toEqual(recentCompletedFasts);
        expect(summary.comparison?.averageProteins).toBeNull();
    });
    it('decodes water entry identities and instants without changing their order', () => {
        const response = waterSnapshot();
        const history = dashboardSnapshotFromSdk(response).hydrationHistory;
        expect(history).toEqual({ entries: [{ id: 'water-entry', timestampUtc: '2026-10-28T20:15:00Z', amountMl: 250 }], hasMore: true });
    });

    it.each(['id', 'timestampUtc', 'amountMl'] as const)('rejects a water entry missing %s', field => {
        const response = waterSnapshot();
        const entry = requiredItem(response.hydrationHistory?.entries, 0);
        expect(Reflect.deleteProperty(entry, field)).toBe(true);
        expect(() => dashboardSnapshotFromSdk(response)).toThrow();
    });

    it('maps dashboard meals using saved snapshots while retaining their original instant and totals', () => {
        const instant = '2026-10-07T00:15:00+05:45';
        const mealCalories = 311.21;
        const itemAmount = 75.5;
        const response: DashboardSnapshotHttpResponse = {
            date: '2026-10-07',
            dateTo: '2026-10-07',
            dailyGoal: 2000,
            weeklyCalorieGoal: 14000,
            statistics: { totalCalories: 311.21, averageProteins: 0, averageFats: 1, averageCarbs: 2, averageFiber: 0 },
            weeklyCalories: [],
            weight: {},
            waist: {},
            meals: {
                total: 1,
                items: [
                    {
                        id: entityId<'meal'>('meal'),
                        date: utcInstant(instant),
                        isNutritionAutoCalculated: true,
                        totalCalories: 311.21,
                        totalProteins: 0,
                        totalFats: 1,
                        totalCarbs: 2,
                        totalFiber: 0,
                        totalAlcohol: 0,
                        items: [
                            {
                                id: 'item',
                                mealId: 'meal',
                                amount: 75.5,
                                productId: 'product',
                                productName: 'Saved product',
                                productBaseUnit: 'Ml',
                                productBaseAmount: 100,
                                productCaloriesPerBase: 2.73,
                            },
                        ],
                    },
                ],
            },
        };
        const meal = requiredItem(dashboardSnapshotFromSdk(response).meals.items, 0);
        expect(meal.date).toBe(instant);
        expect(meal.totalCalories).toBe(mealCalories);
        expect(requiredItem(meal.items, 0).amount).toBe(itemAmount);
        expect(requiredItem(meal.items, 0).product).toMatchObject({
            id: 'product',
            name: 'Saved product',
            baseUnit: 'ML',
            baseAmount: 100,
            caloriesPerBase: 2.73,
        });
    });
});

function waterSnapshot(): DashboardSnapshotHttpResponse {
    return {
        date: '2026-10-28',
        dateTo: '2026-10-28',
        dailyGoal: 2000,
        weeklyCalorieGoal: 14000,
        statistics: { totalCalories: 0, averageProteins: 0, averageFats: 0, averageCarbs: 0, averageFiber: 0 },
        weeklyCalories: [],
        weight: {},
        waist: {},
        meals: { items: [], total: 0 },
        hydrationHistory: { entries: [{ id: 'water-entry', timestampUtc: '2026-10-28T20:15:00Z', amountMl: 250 }], hasMore: true },
    };
}
