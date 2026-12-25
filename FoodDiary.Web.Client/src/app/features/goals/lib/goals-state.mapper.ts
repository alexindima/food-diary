import { type DayCalorieKey, DAYS_OF_WEEK, type GoalsResponse, type UpdateGoalsRequest } from '../../../shared/models/goals.data';

export type MacroKey = 'protein' | 'fats' | 'carbs' | 'fiber';
export type BodyTargetKey = 'weight' | 'waist';

export function getGoalChanges(current: UpdateGoalsRequest, source: UpdateGoalsRequest): UpdateGoalsRequest {
    const changes = getScheduleChanges(current, source);
    for (const key of [
        'dailyCalorieTarget',
        'proteinTarget',
        'fatTarget',
        'carbTarget',
        'fiberTarget',
        'waterGoal',
        'desiredWeightKg',
        'desiredWaistCm',
    ] as const) {
        if (current[key] !== undefined && current[key] !== source[key]) {
            changes[key] = current[key];
        }
    }

    return changes;
}

function getScheduleChanges(current: UpdateGoalsRequest, source: UpdateGoalsRequest): UpdateGoalsRequest {
    const changes: UpdateGoalsRequest = {};
    if (current.calorieCyclingEnabled !== undefined && current.calorieCyclingEnabled !== source.calorieCyclingEnabled) {
        changes.calorieCyclingEnabled = current.calorieCyclingEnabled;
    }
    // A last stepper edit can share its autosave with switching off. Keep it in that same PATCH.
    if ([current.calorieCyclingEnabled, source.calorieCyclingEnabled].includes(true)) {
        if (current.scaleMacrosWithCalories !== undefined && current.scaleMacrosWithCalories !== source.scaleMacrosWithCalories) {
            changes.scaleMacrosWithCalories = current.scaleMacrosWithCalories;
        }
        for (const { key } of DAYS_OF_WEEK) {
            if (current[key] !== undefined && (source.calorieCyclingEnabled !== true || current[key] !== source[key])) {
                changes[key] = current[key];
            }
        }
    }
    return changes;
}

export function createDayCalories(value: number): Record<DayCalorieKey, number> {
    return {
        mondayCalories: value,
        tuesdayCalories: value,
        wednesdayCalories: value,
        thursdayCalories: value,
        fridayCalories: value,
        saturdayCalories: value,
        sundayCalories: value,
    };
}

export function createDayCaloriesFromGoals(goals: Partial<GoalsResponse> | null): Record<DayCalorieKey, number> {
    const fallback = goals?.calorieCyclingEnabled === true ? (goals.dailyCalorieTarget ?? 0) : 0;
    const days = createDayCalories(fallback);
    for (const { key } of DAYS_OF_WEEK) {
        days[key] = goals?.[key] ?? fallback;
    }
    return days;
}
