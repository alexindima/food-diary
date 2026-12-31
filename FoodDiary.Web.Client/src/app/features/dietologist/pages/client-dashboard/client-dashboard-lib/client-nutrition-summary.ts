import {
    METRIC_LABEL_KEYS,
    nutrientColor,
    type TrendNutrient,
} from '../../../../../components/shared/nutrition-weekly-trend-card/nutrition-trend-view';
import type { MeasurementSystemService } from '../../../../../shared/measurements/measurement-system.service';
import type { DietologistClientGoals, DietologistPermissions } from '../../../../../shared/models/dietologist.data';
import type { ClientValueFormatting } from '../../../lib/client-value-formatting';
import type { ClientPeriodComparison, DietologistDashboardSnapshot } from '../../../lib/dietologist-dashboard.data';
import { buildWaistView, buildWeightView, type ClientBodyMeasurementView } from './client-dashboard.mapper';
import { comparisonDifference } from './client-nutrition-comparison';

const PERCENT = 100;
type ClientMeasure = { label: string; current: ClientBodyMeasurementView | null; target: string | null };

function present(value: number | null | undefined): value is number {
    return value !== null && value !== undefined;
}

export function clientMeasures(
    snapshot: DietologistDashboardSnapshot | null,
    permissions: DietologistPermissions,
    goals: DietologistClientGoals | null,
    { system, format }: { system: MeasurementSystemService; format: ClientValueFormatting },
): ClientMeasure[] {
    const { desiredWeightKg: weight, desiredWaistCm: waist, hydrationGoal, waterGoal, stepGoal: steps } = goals ?? {};
    const water = hydrationGoal ?? waterGoal;
    const units = system.system() === 'imperial' ? (['lb', 'in'] as const) : (['kg', 'cm'] as const);
    return [
        {
            label: 'DIETOLOGIST_NUTRITION.WEIGHT',
            current: permissions.shareWeight ? buildWeightView(snapshot, system.system(), format) : null,
            target: present(weight) ? format.number(system.displayWeight(weight), units[0], 1) : null,
        },
        {
            label: 'DIETOLOGIST_NUTRITION.WAIST',
            current: permissions.shareWaist ? buildWaistView(snapshot, system.system(), format) : null,
            target: present(waist) ? format.number(system.displayLength(waist), units[1], 1) : null,
        },
        { label: 'DIETOLOGIST_NUTRITION.WATER', current: null, target: present(water) ? format.number(water, 'ml') : null },
        { label: 'DIETOLOGIST_NUTRITION.STEPS', current: null, target: present(steps) ? format.number(steps) : null },
    ].filter(item => item.current !== null || item.target !== null);
}

type ClientNutrient = {
    label: string;
    color: string;
    value: string | null;
    target: string | null;
    progress: number | null;
    excess: number;
    previous: string | null;
    difference: string | null;
};

function nutrientProgress(average: number | undefined, target: number | null | undefined): Pick<ClientNutrient, 'progress' | 'excess'> {
    if (average === undefined || !present(target) || target <= 0) {
        return { progress: null, excess: 0 };
    }
    // Use the same whole grams as the adjacent labels so equal values never show an overage.
    const value = Math.max(0, Math.round(average));
    const goal = Math.round(target);
    if (goal === 0) {
        return { progress: null, excess: 0 };
    }
    if (value <= goal) {
        return { progress: (PERCENT * value) / goal, excess: 0 };
    }
    const progress = (PERCENT * goal) / value;
    return { progress, excess: PERCENT - progress };
}

export function clientNutrients(
    snapshot: DietologistDashboardSnapshot | null,
    goals: DietologistClientGoals | null,
    format: ClientValueFormatting,
    {
        shareGoals,
        hasMeals,
        comparison,
        incomplete,
    }: { shareGoals: boolean; hasMeals: boolean; comparison?: ClientPeriodComparison | null; incomplete?: boolean },
): ClientNutrient[] {
    const { averageProteins, averageFats, averageCarbs, averageFiber } = (hasMeals ? snapshot?.statistics : undefined) ?? {};
    const prior: Partial<ClientPeriodComparison> = comparison ?? {};
    const { proteinGoal, fatGoal, carbGoal, fiberGoal } = snapshot?.statistics ?? {};
    const { proteinTarget, fatTarget, carbTarget, fiberTarget } = goals ?? {};
    const goal = (period: number | null | undefined, fallback: number | null | undefined): number | null | undefined => {
        if (!shareGoals) {
            return null;
        }
        return period === undefined ? fallback : period;
    };
    const metric = (key: TrendNutrient, average?: number, target?: number | null, previous?: number | null): ClientNutrient => ({
        label: METRIC_LABEL_KEYS[key],
        color: nutrientColor(key),
        value: average === undefined ? null : format.number(average),
        target: present(target) ? format.number(target) : null,
        previous: present(previous) ? format.number(previous) : null,
        difference: incomplete === true ? null : comparisonDifference(average, previous, format),
        ...nutrientProgress(average, target),
    });
    return [
        metric('proteins', averageProteins, goal(proteinGoal, proteinTarget), prior.averageProteins),
        metric('fats', averageFats, goal(fatGoal, fatTarget), prior.averageFats),
        metric('carbs', averageCarbs, goal(carbGoal, carbTarget), prior.averageCarbs),
        metric('fiber', averageFiber, goal(fiberGoal, fiberTarget), prior.averageFiber),
    ].filter(item => item.value !== null || item.target !== null || item.previous !== null);
}
