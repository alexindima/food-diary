import { devDay, devRecord } from '../../../shared/development/development-input';
import { connectDevelopmentScreen, DevelopmentToolError } from '../../../shared/development/development-tools';
import { formatDateInputValue, parseLocalDateInputValue } from '../../../shared/lib/local-date.utils';
import type { StatisticsFacade } from './statistics.facade';
import { isNutritionTab, isStatisticsRange } from './statistics-data-mapper';

function readCustomPeriod(value: Record<string, unknown>): { start: Date; end: Date } | null {
    if (value['dateFrom'] === undefined && value['dateTo'] === undefined) {
        return null;
    }
    const start = parseLocalDateInputValue(devDay(value['dateFrom']));
    const end = parseLocalDateInputValue(devDay(value['dateTo']));
    if (start === null || end === null || start > end) {
        throw new DevelopmentToolError('Use an ordered custom calendar range.');
    }
    return { start, end };
}

function reportTotals(statistics: ReturnType<StatisticsFacade['chartStatisticsData']>): { totalCalories: number; trackedDays: number } {
    return {
        totalCalories: statistics?.calories.reduce<number>((sum, value) => sum + (value ?? 0), 0) ?? 0,
        trackedDays: statistics?.mealStructure?.trackedDayCount ?? 0,
    };
}
export function connectStatisticsDevelopmentScreen(facade: StatisticsFacade): void {
    const period = (range: { start: Date; end: Date }): { dateFrom: string; dateTo: string } => ({
        dateFrom: formatDateInputValue(range.start),
        dateTo: formatDateInputValue(range.end),
    });
    connectDevelopmentScreen({
        kind: 'statistics',
        read: () => {
            const selected = period(facade.currentRange());
            const applied = facade.appliedRange();
            const current = applied !== null && JSON.stringify(period(applied)) === JSON.stringify(selected);
            const statistics = facade.chartStatisticsData();
            const available = statistics !== null && current && !facade.isLoading() && !facade.hasLoadError();
            const { trackedDays, totalCalories } = reportTotals(statistics);
            return {
                filterFields: ['range', 'dateFrom', 'dateTo', 'nutritionTab'],
                range: facade.selectedRange(),
                period: selected,
                appliedPeriod: applied === null ? null : period(applied),
                timeZone: facade.timeZoneId(),
                quantizationDays: 1,
                nutritionTab: facade.selectedNutritionTab(),
                units: { calories: 'kcal', nutrients: 'g', weight: 'kg', waist: 'cm' },
                loading: facade.isLoading(),
                error: facade.hasLoadError(),
                available,
                provenance: facade.requestProvenance(),
                aggregates: available
                    ? {
                          trackedDays,
                          periodDays: facade.report().overall.days,
                          averageCalories: trackedDays > 0 ? totalCalories / trackedDays : null,
                          calorieGoal: facade.report().overall.goals.calories,
                          totalCalories,
                          nutrients: statistics.aggregatedNutrients,
                          mealStructure: statistics.mealStructure,
                      }
                    : null,
            };
        },
        setFilters: input => {
            const value = devRecord(input, ['range', 'dateFrom', 'dateTo', 'nutritionTab']);
            const custom = readCustomPeriod(value);
            const range = value['range'] ?? (custom === null ? facade.selectedRange() : 'custom');
            const tab = value['nutritionTab'] ?? facade.selectedNutritionTab();
            if (!isStatisticsRange(range) || !isNutritionTab(tab)) {
                throw new DevelopmentToolError('Unsupported statistics range or nutrition tab.');
            }
            if (custom !== null) {
                if (range !== 'custom') {
                    throw new DevelopmentToolError('Use an ordered custom calendar range.');
                }
                facade.customRangeModel.set({ range: custom });
            }
            facade.changeRange(range);
            facade.changeNutritionTab(tab);
        },
    });
}
