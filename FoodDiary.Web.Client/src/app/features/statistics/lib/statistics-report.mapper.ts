import { formatDateInputValue } from '../../../shared/lib/local-date.utils';
import { requiredAt } from '../../../shared/lib/required-at';
import type { User } from '../../../shared/models/user.data';
import type { AggregatedStatistics, StatisticsDay, StatisticsSummary } from '../models/statistics.data';
import type {
    DailyMetric,
    StatisticsBucket,
    StatisticsComparison,
    StatisticsGrain,
    StatisticsMeasures,
    StatisticsMetric,
    StatisticsMode,
    StatisticsReport,
    StatisticsValues,
} from '../models/statistics-report';
import { addCalendarDays, type DateRange, getDateRangeDayCount, shiftPeriod } from './statistics-data-mapper';

const ISO_DAY_LENGTH = 10;
const PARTS = ['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Other'];
const MAX_DAILY_POINTS = 32;
const MAX_WEEKLY_DAYS = 98;
const MAX_FORTNIGHT_DAYS = 200;
const WEEK = 7;
const MONDAY = 1;
const EMPTY: StatisticsValues = { calories: null, protein: null, fat: null, carbs: null, fiber: null, water: null };

export type StatisticsSelection = { index: number | null; drillIndex: number | null; mean: boolean };
export const INITIAL_SELECTION: StatisticsSelection = { index: null, drillIndex: null, mean: false };

type RecordDay = {
    date: Date;
    values: StatisticsValues;
    goals: StatisticsValues;
    food?: AggregatedStatistics;
    detail?: StatisticsDay;
};
type Series = { date: Date; today: RecordDay; prior: RecordDay | undefined };
type ReportInput = {
    days: readonly Series[];
    metric: StatisticsMetric;
    selection: StatisticsSelection;
    mode: StatisticsMode;
    compare: boolean;
    comparisonAvailable: boolean;
};

function goal(value: number | null | undefined, allowZero = false): number | null {
    if (allowZero && value === 0) {
        return 0;
    }
    return value !== null && value !== undefined && value > 0 ? value : null;
}
function dailyGoals(detail: StatisticsDay | undefined, profile: User | null): StatisticsValues {
    // A missing historical target is different from a legacy response without any history.
    if (detail !== undefined) {
        // Only a scheduled zero survives in the calorie history. Its scaled macros can also be zero.
        const scheduledZero = detail.calorieGoal === 0;
        return {
            calories: goal(detail.calorieGoal, true),
            protein: goal(detail.proteinGoal, scheduledZero),
            fat: goal(detail.fatGoal, scheduledZero),
            carbs: goal(detail.carbGoal, scheduledZero),
            fiber: goal(detail.fiberGoal),
            water: goal(detail.waterGoalMl),
        };
    }
    return {
        calories: goal(profile?.dailyCalorieTarget),
        protein: goal(profile?.proteinTarget),
        fat: goal(profile?.fatTarget),
        carbs: goal(profile?.carbTarget),
        fiber: goal(profile?.fiberTarget),
        water: goal(profile?.hydrationGoal ?? profile?.waterGoal),
    };
}
function readDays(range: DateRange, data: StatisticsSummary | null, profile: User | null): RecordDay[] {
    const detailByDate = new Map(data?.days?.map(day => [day.date.slice(0, ISO_DAY_LENGTH), day]));
    const nutrition = data?.nutrition ?? [];
    const count = getDateRangeDayCount(range);
    // The calendar date of a daily bucket can differ from the UTC date of its start.
    const sparse = nutrition.length !== count ? new Map(nutrition.map(day => [formatDateInputValue(day.dateFrom), day])) : null;
    return Array.from({ length: count }, (_, i) => {
        const date = addCalendarDays(range.start, i);
        const key = formatDateInputValue(date);
        const detail = detailByDate.get(key);
        const food = sparse !== null ? sparse.get(key) : nutrition[i];
        const logged =
            food !== undefined &&
            (food.trackedDayCount !== undefined ? food.trackedDayCount > 0 : (food.mealCount ?? 0) > 0 || food.totalCalories > 0);
        const water = detail?.waterMl ?? null;
        const values = logged
            ? {
                  calories: food.totalCalories,
                  protein: food.totalProteins,
                  fat: food.totalFats,
                  carbs: food.totalCarbs,
                  fiber: food.totalFiber,
                  water,
              }
            : { ...EMPTY, water };
        return { date, values, goals: dailyGoals(detail, profile), food, detail };
    });
}

export function buildStatisticsDays(
    range: DateRange,
    summary: StatisticsSummary | null,
    previous: StatisticsSummary | null,
    profile: User | null,
): Series[] {
    const earlier = previous !== null ? readDays(shiftPeriod(range, -1), previous, profile) : [];
    return readDays(range, summary, profile).map((today, i) => ({ today, prior: earlier[i], date: today.date }));
}

export function buildStatisticsMeasures(days: readonly Series[], summary: StatisticsSummary | null): StatisticsMeasures {
    const weights = new Map(summary?.weight.map(point => [point.startDate.slice(0, ISO_DAY_LENGTH), goal(point.averageWeightKg)]));
    const waists = new Map(summary?.waist.map(point => [point.startDate.slice(0, ISO_DAY_LENGTH), goal(point.averageCircumferenceCm)]));
    const keys = days.map(day => formatDateInputValue(day.date));
    return {
        weight: keys.map(day => weights.get(day) ?? null),
        waist: keys.map(day => waists.get(day) ?? null),
        water: days.map(day => day.today.values.water),
    };
}

function grainFor(count: number): StatisticsGrain {
    if (count <= MAX_DAILY_POINTS) {
        return 'day';
    }
    if (count <= MAX_WEEKLY_DAYS) {
        return 'week';
    }
    return count <= MAX_FORTNIGHT_DAYS ? 'fortnight' : 'month';
}
function partition(days: readonly Series[], grain: StatisticsGrain): Series[][] {
    const buckets: Series[][] = [];
    for (const day of days) {
        const current = buckets.at(-1);
        const monday = day.date.getDay() === MONDAY;
        const split =
            grain === 'day' ||
            (grain === 'month' ? day.date.getDate() === 1 : monday && (grain === 'week' || (current?.length ?? 0) > WEEK));
        if (current === undefined || split) {
            buckets.push([day]);
        } else {
            current.push(day);
        }
    }
    return buckets;
}
function calorieParts(record: AggregatedStatistics): number[] {
    return [
        record.breakfastCalories ?? 0,
        record.lunchCalories ?? 0,
        record.dinnerCalories ?? 0,
        record.snackCalories ?? 0,
        record.otherCalories ?? 0,
    ];
}
function getParts(day: RecordDay, metric: DailyMetric): readonly number[] {
    if (metric === 'water') {
        return day.detail?.waterByTimeMl ?? [];
    }
    if (day.detail === undefined) {
        return metric === 'calories' && day.food !== undefined ? calorieParts(day.food) : [];
    }
    const field = metric === 'protein' ? 'proteins' : metric === 'fat' ? 'fats' : metric;
    return sumByMealType(day.detail.meals, field);
}

function sumByMealType(meals: StatisticsDay['meals'], field: 'proteins' | 'fats' | 'carbs' | 'fiber' | 'calories'): readonly number[] {
    const result = PARTS.map(() => 0);
    for (const meal of meals) {
        const pos = PARTS.indexOf(meal.type);
        const index = pos === -1 ? PARTS.length - 1 : pos;
        result[index] = (result[index] ?? 0) + meal[field];
    }
    return result;
}
function aggregate(days: readonly RecordDay[], goals = false): StatisticsValues {
    const food = days.filter(day => day.values.calories !== null);
    const water = days.filter(day => day.values.water !== null);
    const mean = (key: DailyMetric): number | null => {
        const tracked = key === 'water' ? water : food;
        // Compare on the same dates as the entries. Empty periods still have a planned daily target.
        const active = goals && tracked.length === 0 ? days : tracked;
        if (active.length === 0) {
            return null;
        }
        let sum = 0;
        for (const day of active) {
            const value = (goals ? day.goals : day.values)[key];
            if (value === null) {
                return null;
            }
            sum += value;
        }
        return sum / active.length;
    };
    return {
        calories: mean('calories'),
        protein: mean('protein'),
        fat: mean('fat'),
        carbs: mean('carbs'),
        fiber: mean('fiber'),
        water: mean('water'),
    };
}
function limits(days: readonly Series[]): DateRange {
    return { start: requiredAt(days, 0).date, end: requiredAt(days, days.length - 1).date };
}
function priorDays(days: readonly Series[]): RecordDay[] {
    return days.flatMap(day => (day.prior !== undefined ? [day.prior] : []));
}
function summarize(group: readonly Series[], metric: DailyMetric): StatisticsBucket {
    const days = group.map(day => day.today);
    const tracked = days.filter(day => day.values[metric] !== null);
    const parts = tracked.map(day => getParts(day, metric));
    return {
        ...limits(group),
        days: group.length,
        tracked: tracked.length,
        values: aggregate(days),
        goals: aggregate(days, true),
        previous: aggregate(priorDays(group)),
        parts:
            parts.length > 0 && parts.every(row => row.length === PARTS.length)
                ? PARTS.map((_, i) => parts.reduce((sum, row) => sum + requiredAt(row, i), 0) / parts.length)
                : [],
    };
}
function compareGroup(days: readonly RecordDay[], metric: DailyMetric): StatisticsComparison {
    const values = days.flatMap(day => day.values[metric] ?? []);
    return {
        days: days.length,
        tracked: values.length,
        average: values.length > 0 ? values.reduce((x, y) => x + y, 0) / values.length : null,
    };
}
function pick(groups: readonly Series[][], metric: DailyMetric, index: number | null): number {
    if (index !== null && index >= 0 && index < groups.length) {
        return index;
    }
    for (let i = groups.length - 1; i >= 0; i--) {
        if (requiredAt(groups, i).some(day => day.today.values[metric] !== null)) {
            return i;
        }
    }
    return groups.length - 1;
}
function groupDays(
    days: readonly Series[],
    selection: StatisticsSelection,
): { view: readonly Series[]; grain: StatisticsGrain; groups: Series[][]; drilled: boolean } {
    const baseGrain = grainFor(days.length);
    const baseGroups = partition(days, baseGrain);
    const drilled = selection.drillIndex !== null && baseGrain !== 'day' && baseGroups[selection.drillIndex] !== undefined;
    const view = drilled && selection.drillIndex !== null ? requiredAt(baseGroups, selection.drillIndex) : days;
    const grain = drilled ? 'day' : baseGrain;
    const groups = drilled ? partition(view, grain) : baseGroups;
    return { view, grain, groups, drilled };
}
export function buildStatisticsReport(input: ReportInput): StatisticsReport {
    const { days, selection, metric, mode, comparisonAvailable } = input;
    const valueKey = metric === 'macros' ? 'calories' : metric;
    const { view, grain, groups, drilled } = groupDays(days, selection);
    const selectedIndex = pick(groups, valueKey, selection.index);
    const mean = grain === 'day' && selection.mean;
    const buckets = groups.map(group => summarize(group, valueKey));
    const overall = summarize(days, valueKey);
    const current = view.map(day => day.today);
    const weekend = (day: RecordDay): boolean => day.date.getDay() === 0 || day.date.getDay() === WEEK - 1;
    return {
        metric,
        mode,
        compare: input.compare && comparisonAvailable && metric !== 'macros',
        comparisonAvailable,
        grain,
        buckets,
        selectedIndex,
        selected: mean ? (drilled ? summarize(view, valueKey) : overall) : requiredAt(buckets, selectedIndex),
        overall,
        mean,
        drilled,
        chartRange: limits(view),
        weekdays: compareGroup(
            current.filter(day => !weekend(day)),
            valueKey,
        ),
        weekends: compareGroup(current.filter(weekend), valueKey),
        currentPeriod: compareGroup(current, valueKey),
        previousPeriod: compareGroup(priorDays(view), valueKey),
    };
}
