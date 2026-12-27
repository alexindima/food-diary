import type { AggregatedStatisticsHttpResponse } from '../../../shared/api/sdk/generated/model/aggregated-statistics-http-response';
import type { StatisticsDayHttpResponse } from '../../../shared/api/sdk/generated/model/statistics-day-http-response';
import { requireSdkFields, sdkInstant } from '../../../shared/api/sdk/sdk-response';
import type { AggregatedStatistics, StatisticsDay } from '../models/statistics.data';

export function aggregatedStatisticsFromSdk(response: AggregatedStatisticsHttpResponse): AggregatedStatistics {
    const value = requireSdkFields(response, [
        'dateFrom',
        'dateTo',
        'totalCalories',
        'averageProteins',
        'averageFats',
        'averageCarbs',
        'averageFiber',
        'totalProteins',
        'totalFats',
        'totalCarbs',
        'totalFiber',
    ]);
    return { ...value, dateFrom: sdkInstant(value.dateFrom), dateTo: sdkInstant(value.dateTo) };
}

export function statisticsDayFromSdk(response: StatisticsDayHttpResponse): StatisticsDay {
    const value = requireSdkFields(response, ['date', 'waterByTimeMl', 'meals']);
    return {
        date: value.date,
        calorieGoal: value.calorieGoal ?? null,
        proteinGoal: value.proteinGoal ?? null,
        fatGoal: value.fatGoal ?? null,
        carbGoal: value.carbGoal ?? null,
        fiberGoal: value.fiberGoal ?? null,
        waterGoalMl: value.waterGoalMl ?? null,
        waterMl: value.waterMl ?? null,
        waterByTimeMl: value.waterByTimeMl,
        meals: value.meals.map(meal => requireSdkFields(meal, ['type', 'mealCount', 'calories', 'proteins', 'fats', 'carbs', 'fiber'])),
    };
}
