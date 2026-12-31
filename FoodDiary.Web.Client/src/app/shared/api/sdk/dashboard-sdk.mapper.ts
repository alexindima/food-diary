import type { DashboardSnapshot } from '../../models/dashboard.data';
import { calendarDate, utcInstant } from '../../models/semantics/date-value';
import { entityId } from '../../models/semantics/entity-id';
import type { TdeeInsight } from '../../models/tdee-insight.data';
import { cycleFromSdk } from './cycle-sdk.mapper';
import { fastingSessionFromSdk } from './fasting-sdk.mapper';
import type { DashboardSnapshotHttpResponse } from './generated/model/dashboard-snapshot-http-response';
import type { TdeeInsightHttpResponse } from './generated/model/tdee-insight-http-response';
import { mealFromSdk } from './meal-sdk.mapper';
import { waistSummaryFromSdk, weightSummaryFromSdk } from './measurement-sdk.mapper';
import { requireSdkFields, sdkEnum, sdkMaybe, sdkNullableFields, sdkOptional } from './sdk-response';

export function tdeeInsightFromSdk(response: TdeeInsightHttpResponse): TdeeInsight {
    const value = requireSdkFields(response, ['confidence', 'dataDaysUsed']);
    return {
        ...sdkNullableFields(value, [
            'estimatedTdee',
            'adaptiveTdee',
            'bmr',
            'suggestedCalorieTarget',
            'currentCalorieTarget',
            'weightTrendPerWeek',
            'goalAdjustmentHint',
        ]),
        goalsRevision: value.goalsRevision,
        tracking: sdkMaybe(value.tracking, tracking => {
            const days = requireSdkFields(tracking, [
                'endDate',
                'nutritionDays',
                'weightCounts',
                'requiredNutritionDays',
                'requiredWeightEntries',
                'requiredWeightSpanDays',
            ]);
            return { ...days, endDate: calendarDate(days.endDate) };
        }),
        confidence: sdkEnum(value.confidence, ['none', 'low', 'medium', 'high'] as const),
    };
}

export function dashboardSnapshotFromSdk(response: DashboardSnapshotHttpResponse): DashboardSnapshot {
    const value = requireSdkFields(response, [
        'date',
        'dateTo',
        'dailyGoal',
        'weeklyCalorieGoal',
        'statistics',
        'weeklyCalories',
        'weight',
        'waist',
        'meals',
    ]);
    const meals = requireSdkFields(value.meals, ['items', 'total']);
    return {
        ...value,
        statistics: requireSdkFields(value.statistics, ['totalCalories', 'averageProteins', 'averageFats', 'averageCarbs', 'averageFiber']),
        weeklyCalories: value.weeklyCalories.map(point => requireSdkFields(point, ['date', 'calories'])),
        weight: {
            ...value.weight,
            latest: sdkOptional(value.weight.latest, point => requireSdkFields(point, ['date', 'weightKg'])),
            previous: sdkOptional(value.weight.previous, point => requireSdkFields(point, ['date', 'weightKg'])),
            desiredWeightKg: value.weight.desiredWeightKg ?? null,
        },
        waist: {
            ...value.waist,
            latest: sdkOptional(value.waist.latest, point => requireSdkFields(point, ['date', 'circumferenceCm'])),
            previous: sdkOptional(value.waist.previous, point => requireSdkFields(point, ['date', 'circumferenceCm'])),
            desiredWaistCm: value.waist.desiredWaistCm ?? null,
        },
        meals: { ...meals, items: meals.items.map(mealFromSdk) },
        weightTrend: value.weightTrend?.map(weightSummaryFromSdk),
        waistTrend: value.waistTrend?.map(waistSummaryFromSdk),
        hydration: sdkMaybe(value.hydration, hydration => {
            const daily = sdkNullableFields(requireSdkFields(hydration, ['dateUtc', 'totalMl']), ['goalMl']);
            return { ...daily, dateUtc: calendarDate(daily.dateUtc) };
        }),
        advice: sdkMaybe(value.advice, advice => requireSdkFields(advice, ['id', 'locale', 'value', 'weight'])),
        hydrationHistory: sdkMaybe(value.hydrationHistory, history => {
            const required = requireSdkFields(history, ['entries', 'hasMore']);
            return {
                hasMore: required.hasMore,
                entries: required.entries.map(entry => {
                    const item = requireSdkFields(entry, ['id', 'timestampUtc', 'amountMl']);
                    return { ...item, id: entityId<'hydration-entry'>(item.id), timestampUtc: utcInstant(item.timestampUtc) };
                }),
            };
        }),
        recentCompletedFasts: sdkMaybe(value.recentCompletedFasts, fasts =>
            fasts.map(item => {
                const fast = requireSdkFields(item, ['startedAtUtc', 'endedAtUtc']);
                return { startedAtUtc: utcInstant(fast.startedAtUtc), endedAtUtc: utcInstant(fast.endedAtUtc) };
            }),
        ),
        currentFastingSession: sdkMaybe(value.currentFastingSession, fastingSessionFromSdk),
        currentCycle: sdkMaybe(value.currentCycle, cycleFromSdk),
        cycleHidden: value.cycleHidden ?? false,
        tdeeInsight: sdkMaybe(value.tdeeInsight, tdeeInsightFromSdk),
        dashboardLayout: sdkMaybe(value.dashboardLayout, layout => ({
            ...layout,
            web: layout.web ?? undefined,
            mobile: layout.mobile ?? undefined,
            setupHintDismissed: layout.setupHintDismissed ?? undefined,
        })),
    };
}
