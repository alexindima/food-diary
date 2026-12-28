import { describe, expect, it } from 'vitest';

import { calculateMaintenance, classicMacros } from './dashboard-setup-calculation';

const example = { birthDate: '1994-05-18', gender: 'F', heightCm: 168, weightKg: 64, activityLevel: 'MODERATE' };
const now = new Date('2026-12-28T00:00:00Z');

describe('dashboard setup maintenance estimate', () => {
    it.each([
        { activityLevel: 'MINIMAL', multiplier: 1.2, calories: 1643 },
        { activityLevel: 'LIGHT', multiplier: 1.375, calories: 1882 },
        { activityLevel: 'MODERATE', multiplier: 1.55, calories: 2122 },
        { activityLevel: 'HIGH', multiplier: 1.725, calories: 2362 },
        { activityLevel: 'EXTREME', multiplier: 1.9, calories: 2601 },
    ])('matches the profile estimate for $activityLevel activity', ({ activityLevel, multiplier, calories }) => {
        expect(calculateMaintenance({ ...example, activityLevel }, now)).toEqual({ bmr: 1369, multiplier, calories });
    });

    it('accepts date-time wire values, the male offset and mixed-case activity', () => {
        const profile = { ...example, birthDate: '1994-05-18T00:00:00Z', gender: 'M', activityLevel: 'Moderate' };
        expect(calculateMaintenance(profile, now)).toEqual({ bmr: 1535, multiplier: 1.55, calories: 2379 });
    });

    it.each([
        { weightKg: 64.05, bmr: 1370, calories: 2124 },
        { weightKg: 64.15, bmr: 1370, calories: 2124 },
        { weightKg: 66.1, bmr: 1390, calories: 2154 },
    ])('rounds both BMR and the activity product to even at $weightKg kg', ({ weightKg, bmr, calories }) => {
        expect(calculateMaintenance({ ...example, weightKg }, now)).toEqual({ bmr, multiplier: 1.55, calories });
    });

    it('uses completed years at midnight UTC, including a leap day birthday in a common year', () => {
        const leap = { ...example, birthDate: '2008-02-29' };
        expect(calculateMaintenance(leap, new Date('2026-02-27T23:59:59.999Z'))).toBeNull();
        expect(calculateMaintenance(leap, new Date('2026-02-28T00:00:00Z'))).toEqual({ bmr: 1439, multiplier: 1.55, calories: 2230 });
    });

    it.each([
        { birthDate: '2008-12-29' },
        { birthDate: '2028-12-28' },
        { birthDate: '1995-02-29' },
        { birthDate: '' },
        { birthDate: '1994-05-18Tinvalid' },
        { gender: 'O' },
        { gender: '' },
        { activityLevel: 'UNKNOWN' },
        { heightCm: null },
        { heightCm: Number.NaN },
        { heightCm: 301 },
        { weightKg: null },
        { weightKg: 0 },
        { weightKg: 501 },
        { weightKg: Number.POSITIVE_INFINITY },
        { heightCm: 10, weightKg: 1 },
    ])('does not provide an automatic estimate for %j', values => {
        expect(calculateMaintenance({ ...example, ...values }, now)).toBeNull();
    });
});

describe('dashboard setup classic macros', () => {
    it.each([
        { calories: 2122, proteins: 159.15, fats: 70.73, carbs: 212.2 },
        { calories: 2000, proteins: 150, fats: 66.67, carbs: 200 },
    ])('applies the editor preset to $calories kcal and rounds to hundredths', ({ calories, ...grams }) => {
        expect(classicMacros(calories)).toEqual(grams);
    });
});
