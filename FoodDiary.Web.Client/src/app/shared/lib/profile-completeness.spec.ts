import { describe, expect, it } from 'vitest';

import { Gender } from '../models/user.data';
import { calculateProfileCompleteness } from './profile-completeness';

const PROFILE = { birthDate: '1990-01-01', gender: Gender.Female, heightCm: 168, activityLevel: 'MODERATE', weightKg: 64 } as const;
const ONE_FIELD_PERCENT = 20;
const TWO_FIELDS_PERCENT = 40;
const ONE_STEP_LEFT = 80;
const FULLY_COMPLETE = 100;
const MAX_HEIGHT_CM = 300;

describe('calculateProfileCompleteness', () => {
    it('starts at zero for both missing user data and empty form values', () => {
        for (const value of [null, undefined]) {
            const progress = calculateProfileCompleteness({
                birthDate: value,
                gender: value,
                heightCm: value,
                activityLevel: value,
                weightKg: null,
            });
            expect(progress.percent).toBe(0);
            expect(progress.nextStep?.target).toBe('birthDate');
        }
    });

    it('counts just the five listed fields, independently of personal details and goals', () => {
        const values = {
            ...PROFILE,
            birthDate: null,
            activityLevel: null,
            weightKg: null,
            firstName: 'Anna',
            waterGoal: 2000,
            desiredWeightKg: 60,
        };
        const progress = calculateProfileCompleteness(values);
        expect(progress.steps.map(({ field, done }) => [field, done])).toEqual([
            ['birthDate', false],
            ['gender', true],
            ['heightCm', true],
            ['activityLevel', false],
            ['weightKg', false],
        ]);
        expect(progress.completed).toBe(2);
        expect(progress.percentPerField).toBe(ONE_FIELD_PERCENT);
        expect(progress.percent).toBe(TWO_FIELDS_PERCENT);
    });

    it.each([
        ['birthDate', 'birthDate'],
        ['gender', 'gender'],
        ['heightCm', 'height'],
        ['activityLevel', 'activity'],
        ['weightKg', 'weight'],
    ])('deducts one equal share for missing %s', (field, target) => {
        const progress = calculateProfileCompleteness({ ...PROFILE, [field]: null });
        expect(progress.percent).toBe(ONE_STEP_LEFT);
        expect(progress.nextStep?.target).toBe(target);
    });

    it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])('requires positive finite measurements instead of %s', measurement => {
        const progress = calculateProfileCompleteness({ ...PROFILE, heightCm: measurement, weightKg: measurement });
        expect(progress.nextStep?.target).toBe('height');
        expect(progress.steps.find(step => step.target === 'weight')?.done).toBe(false);
    });

    it('recognizes an explicit moderate activity level with a measured weight', () => {
        const progress = calculateProfileCompleteness(PROFILE);
        expect(progress.percent).toBe(FULLY_COMPLETE);
        expect(progress.nextStep).toBeUndefined();
    });

    it('uses the same upper height bound as the editor for persisted measurements', () => {
        expect(calculateProfileCompleteness({ ...PROFILE, heightCm: MAX_HEIGHT_CM }).percent).toBe(FULLY_COMPLETE);
        const progress = calculateProfileCompleteness({ ...PROFILE, heightCm: MAX_HEIGHT_CM + 1 });
        expect(progress.percent).toBe(ONE_STEP_LEFT);
        expect(progress.nextStep?.target).toBe('height');
    });
});
