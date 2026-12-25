import type { ActivityLevelOption } from '../models/user.data';

type ProfileInputs = {
    birthDate: string | null | undefined;
    gender: string | null | undefined;
    heightCm: number | null | undefined;
    activityLevel: ActivityLevelOption | null | undefined;
    weightKg: number | null;
};

export const MAX_PROFILE_HEIGHT_CM = 300;
const COMPLETE_PROFILE_PERCENTAGE = 100;
const COMPLETION_STEPS = [
    { field: 'birthDate', target: 'birthDate', label: 'USER_MANAGE.COVER.BIRTH_DATE', title: 'USER_MANAGE.BIRTH_DATE' },
    { field: 'gender', target: 'gender', label: 'USER_MANAGE.COVER.GENDER', title: 'USER_MANAGE.GENDER' },
    { field: 'heightCm', target: 'height', label: 'USER_MANAGE.COVER.HEIGHT', title: 'USER_MANAGE.METRICS.HEIGHT' },
    { field: 'activityLevel', target: 'activity', label: 'USER_MANAGE.COVER.ACTIVITY', title: 'USER_MANAGE.ACTIVITY_LEVEL' },
    { field: 'weightKg', target: 'weight', label: 'USER_MANAGE.COVER.WEIGHT', title: 'USER_MANAGE.METRICS.WEIGHT' },
] as const;

type CompletionStep = (typeof COMPLETION_STEPS)[number];
export type ProfileCompletionTarget = Exclude<CompletionStep['target'], 'weight'>;

export type ProfileCompleteness = {
    nextStep: CompletionStep | undefined;
    steps: Array<CompletionStep & { done: boolean }>;
    completed: number;
    percent: number;
    percentPerField: number;
};

function hasFieldValue(values: ProfileInputs, field: keyof ProfileInputs): boolean {
    const value = values[field];
    if (typeof value === 'number') {
        return Number.isFinite(value) && value > 0 && (field !== 'heightCm' || value <= MAX_PROFILE_HEIGHT_CM);
    }
    return (value?.trim().length ?? 0) > 0;
}

export const calculateProfileCompleteness = (values: ProfileInputs): ProfileCompleteness => {
    const steps = COMPLETION_STEPS.map(step => ({ ...step, done: hasFieldValue(values, step.field) }));
    const completed = steps.filter(step => step.done).length;
    const percentPerField = COMPLETE_PROFILE_PERCENTAGE / steps.length;
    return {
        steps,
        nextStep: steps.find(step => !step.done),
        completed,
        percent: Math.round(completed * percentPerField),
        percentPerField,
    };
};
