import type { GoalsResponse } from '../../../shared/models/goals.data';
import type { User } from '../../../shared/models/user.data';
import type { ProfileGoalUpdate } from '../../goals/contracts/profile-goal-actions';

export type { ProfileGoalUpdate };

export type ProfileGoalValues = {
    desiredWeightKg: number | null;
    desiredWaistCm: number | null;
    dailyCalorieTarget: number | null;
    waterGoal: number | null;
};

export function profileGoals(user: User | null): ProfileGoalValues {
    return {
        desiredWeightKg: goalValue(user?.desiredWeightKg),
        desiredWaistCm: goalValue(user?.desiredWaistCm),
        dailyCalorieTarget: goalValue(user?.dailyCalorieTarget),
        waterGoal: goalValue(user?.waterGoal ?? user?.hydrationGoal),
    };
}

function goalValue(value: number | undefined): number | null {
    return value === 0 ? null : (value ?? null);
}

export function profileGoalUpdate(
    current: ProfileGoalValues,
    original: ProfileGoalValues,
    revision: string | undefined,
): ProfileGoalUpdate | undefined {
    const patch: ProfileGoalUpdate = {};
    // Null cancels a body goal. Nutrition goals use zero to clear, since null leaves them untouched.
    for (const key of ['desiredWeightKg', 'desiredWaistCm'] as const) {
        if (current[key] !== original[key]) {
            patch[key] = current[key];
        }
    }
    for (const key of ['dailyCalorieTarget', 'waterGoal'] as const) {
        if (current[key] !== original[key]) {
            patch[key] = current[key] ?? 0;
        }
    }
    return Object.keys(patch).length > 0 ? { ...patch, expectedRevision: revision } : undefined;
}

export function withSavedProfileGoals(user: User, goals: GoalsResponse): User {
    return {
        ...user,
        goalsRevision: goals.revision,
        desiredWeightKg: goals.desiredWeightKg ?? undefined,
        desiredWaistCm: goals.desiredWaistCm ?? undefined,
        dailyCalorieTarget: goals.dailyCalorieTarget ?? undefined,
        waterGoal: goals.waterGoal ?? undefined,
        hydrationGoal: user.hydrationGoal === undefined ? undefined : (goals.waterGoal ?? undefined),
    };
}
