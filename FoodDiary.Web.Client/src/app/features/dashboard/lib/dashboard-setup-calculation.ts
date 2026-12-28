import { parseCalendarDateUtc } from '../../../shared/lib/local-date.utils';
import { CLASSIC_MACRO_SHARES, gramsForShare } from '../../../shared/lib/macro-goals';
import { MANUAL_NUTRITION_MAX_CALORIES } from '../../../shared/lib/nutrition.constants';
import { roundToEven } from '../../../shared/lib/nutrition-form.utils';
import { MAX_PROFILE_HEIGHT_CM } from '../../../shared/lib/profile-completeness';
import type { ActivityLevelOption } from '../../../shared/models/user.data';
import { WEIGHT_MEASUREMENT_LIMITS } from '../../weight-history/contracts/weight-measurement-actions';

export const MIN_SETUP_CALORIES = 1;
export const MAX_SETUP_CALORIES = MANUAL_NUTRITION_MAX_CALORIES;

const ADULT_AGE = 18;
const ACTIVITY_MULTIPLIERS = new Map<string, number>(
    Object.entries({
        MINIMAL: 1.2,
        LIGHT: 1.375,
        MODERATE: 1.55,
        HIGH: 1.725,
        EXTREME: 1.9,
    } satisfies Record<ActivityLevelOption, number>),
);
const MIFFLIN = { weight: 10, height: 6.25, age: 5 } as const;
const MIFFLIN_OFFSETS = new Map<string, number>(Object.entries({ M: 5, F: -161 }));

type SetupMeasurements = {
    birthDate: string;
    gender: string;
    heightCm: number | null;
    weightKg: number | null;
    activityLevel: string;
};

type MaintenanceEstimate = { bmr: number; multiplier: number; calories: number };

// Match User.Tdee.cs: UTC day, with Feb 29 birthdays observed on Feb 28 in non-leap years.
function completedYears(birthDate: string, now: Date): number | null {
    const birth = parseCalendarDateUtc(birthDate);
    if (birth === null || !Number.isFinite(Date.parse(birthDate)) || !Number.isFinite(now.getTime())) {
        return null;
    }
    const year = now.getUTCFullYear();
    const month = birth.getUTCMonth();
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const birthday = Date.UTC(year, month, Math.min(lastDay, birth.getUTCDate()));
    return year - birth.getUTCFullYear() - (now.getTime() < birthday ? 1 : 0);
}

function validWeight(value: number | null): value is number {
    return value !== null && value >= WEIGHT_MEASUREMENT_LIMITS.min && value <= WEIGHT_MEASUREMENT_LIMITS.max;
}

function validHeight(value: number | null): value is number {
    return value !== null && value > 0 && value <= MAX_PROFILE_HEIGHT_CM;
}

export function calculateMaintenance(input: SetupMeasurements, now: Date): MaintenanceEstimate | null {
    const { weightKg, heightCm } = input;
    if (!validWeight(weightKg) || !validHeight(heightCm)) {
        return null;
    }
    const age = completedYears(input.birthDate, now);
    const multiplier = ACTIVITY_MULTIPLIERS.get(input.activityLevel.toUpperCase());
    const offset = MIFFLIN_OFFSETS.get(input.gender.toUpperCase());
    if (multiplier === undefined || offset === undefined || age === null || age < ADULT_AGE) {
        return null;
    }

    // The API rounds twice, first the basal estimate and then the activity-adjusted value.
    const bmr = roundToEven(MIFFLIN.weight * weightKg + MIFFLIN.height * heightCm - MIFFLIN.age * age + offset);
    const calories = roundToEven(bmr * multiplier);
    return calories >= MIN_SETUP_CALORIES && calories <= MAX_SETUP_CALORIES ? { bmr, multiplier, calories } : null;
}

export function classicMacros(calories: number): { proteins: number; fats: number; carbs: number } {
    return {
        proteins: gramsForShare('protein', CLASSIC_MACRO_SHARES.protein, calories),
        fats: gramsForShare('fats', CLASSIC_MACRO_SHARES.fats, calories),
        carbs: gramsForShare('carbs', CLASSIC_MACRO_SHARES.carbs, calories),
    };
}
