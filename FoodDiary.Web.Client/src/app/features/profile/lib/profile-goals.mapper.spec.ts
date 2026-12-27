import { describe, expect, it } from 'vitest';

import { entityId } from '../../../shared/models/semantics/entity-id';
import type { User } from '../../../shared/models/user.data';
import { profileGoals, profileGoalUpdate, withSavedProfileGoals } from './profile-goals.mapper';

const user: User = {
    id: entityId<'user'>('profile'),
    email: null,
    hasPassword: false,
    isActive: true,
    isEmailConfirmed: false,
    pushNotificationsEnabled: false,
    fastingPushNotificationsEnabled: false,
    socialPushNotificationsEnabled: false,
    fastingCheckInReminderHours: 12,
    fastingCheckInFollowUpReminderHours: 20,
    desiredWeightKg: 62.75,
    desiredWaistCm: 74.25,
    dailyCalorieTarget: 1800,
    hydrationGoal: 2200,
    proteinTarget: 92,
    goalsRevision: '10',
};

describe('profile goals', () => {
    it('clears missing hydration targets without introducing an alias on older profiles', () => {
        const cleared = { waterGoal: null, calorieCyclingEnabled: false };
        expect(withSavedProfileGoals(user, cleared)).toMatchObject({ waterGoal: undefined, hydrationGoal: undefined });
        const legacy = { ...user, hydrationGoal: undefined };
        expect(withSavedProfileGoals(legacy, { ...cleared, waterGoal: 2100 })).toMatchObject({ waterGoal: 2100, hydrationGoal: undefined });
    });

    it('uses the canonical values and treats zero or absent targets as empty', () => {
        expect(profileGoals(user)).toEqual({ desiredWeightKg: 62.75, desiredWaistCm: 74.25, dailyCalorieTarget: 1800, waterGoal: 2200 });
        expect(profileGoals({ ...user, waterGoal: 0, dailyCalorieTarget: 0, desiredWeightKg: 0, desiredWaistCm: 0 })).toEqual(
            profileGoals(null),
        );
        expect(profileGoals(null)).toEqual({ desiredWeightKg: null, desiredWaistCm: null, dailyCalorieTarget: null, waterGoal: null });
    });

    it('sends only edited fields against the original revision without resubmitting rounded measurements', () => {
        const original = profileGoals(user);
        expect(profileGoalUpdate({ ...original }, original, user.goalsRevision)).toBeUndefined();
        expect(profileGoalUpdate({ ...original, waterGoal: 2400 }, original, user.goalsRevision)).toStrictEqual({
            expectedRevision: '10',
            waterGoal: 2400,
        });
    });

    it('distinguishes clearing body goals from disabling calorie and water targets', () => {
        expect(profileGoalUpdate(profileGoals(null), profileGoals(user), user.goalsRevision)).toStrictEqual({
            expectedRevision: '10',
            desiredWeightKg: null,
            desiredWaistCm: null,
            dailyCalorieTarget: 0,
            waterGoal: 0,
        });
    });

    it('merges the confirmed targets while preserving unrelated user data and updating the hydration alias', () => {
        const saved = withSavedProfileGoals(user, {
            revision: '11',
            desiredWeightKg: null,
            desiredWaistCm: 72,
            dailyCalorieTarget: 1900,
            waterGoal: 2400,
            calorieCyclingEnabled: true,
        });
        expect(profileGoals(saved)).toEqual({ desiredWeightKg: null, desiredWaistCm: 72, dailyCalorieTarget: 1900, waterGoal: 2400 });
        expect(saved).toMatchObject({ id: user.id, goalsRevision: '11', hydrationGoal: 2400, proteinTarget: 92 });
    });
});
