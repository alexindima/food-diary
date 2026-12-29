import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { UserService } from '../../../shared/api/user.service';
import type { WeightEntrySummary } from '../../../shared/models/dashboard.data';
import type { GoalsResponse } from '../../../shared/models/goals.data';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { User } from '../../../shared/models/user.data';
import type { WeightEntry } from '../../../shared/models/weight-entry.data';
import { NutritionDataInvalidationService } from '../../../shared/state/nutrition-data-invalidation.service';
import { PROFILE_GOAL_ACTIONS, type ProfileGoalActions } from '../../goals/contracts/profile-goal-actions';
import { WEIGHT_MEASUREMENT_ACTIONS, type WeightMeasurementActions } from '../../weight-history/contracts/weight-measurement-actions';
import { DashboardSetupDraft } from '../models/dashboard-setup';
import { DashboardSetupSaveFacade } from './dashboard-setup-save.facade';

const DAY = '2026-12-28';
const MIDNIGHT = '2026-12-28T00:00:00.000Z';
const CALORIES = 2122;
const CUSTOM = 2000;
const WEIGHT = 64;
const REVIEW_STEP = 3;
const ACCOUNT: User = {
    id: entityId<'user'>('owner'),
    email: null,
    hasPassword: false,
    isActive: true,
    isEmailConfirmed: true,
    pushNotificationsEnabled: false,
    fastingPushNotificationsEnabled: false,
    socialPushNotificationsEnabled: false,
    fastingCheckInReminderHours: 8,
    fastingCheckInFollowUpReminderHours: 2,
    goalsRevision: 'reviewed-revision',
    dashboardLayout: { web: ['meals'], mobile: ['summary'] },
};
const OTHER_ACCOUNT = { ...ACCOUNT, id: entityId<'user'>('another-owner') };
const COMPLETED = { ...ACCOUNT, dashboardLayout: { ...ACCOUNT.dashboardLayout, setupHintDismissed: true } };
const PROFILE = { birthDate: '1994-05-18', gender: 'F', heightCm: 168, activityLevel: 'MODERATE' } as const;
const GOALS: GoalsResponse = { revision: 'updated', calorieCyclingEnabled: false, dailyCalorieTarget: CALORIES };
const ENTRY: WeightEntry = {
    id: entityId<'weight-entry'>('measurement'),
    userId: ACCOUNT.id,
    date: calendarDate(MIDNIGHT),
    revision: 'entry-revision',
    weightKg: WEIGHT,
};

class SetupWriterHarness {
    public readonly user = signal<User | null>(ACCOUNT);
    public readonly updateGoals = vi.fn<ProfileGoalActions['updateGoals']>().mockReturnValue(of(GOALS));
    public readonly saveWeight = vi.fn<WeightMeasurementActions['save']>().mockReturnValue(of(ENTRY));
    public readonly updateProfile = vi.fn<UserService['update']>().mockReturnValue(of(COMPLETED));
    public readonly toast = { success: vi.fn(), error: vi.fn() };
    public readonly writer: DashboardSetupSaveFacade;
    public readonly invalidation: NutritionDataInvalidationService;
    public readonly draft: DashboardSetupDraft;

    public constructor(latest: WeightEntrySummary | null = null, todayEntry: WeightEntry | null = null, owner: User = ACCOUNT) {
        this.user.set(owner);
        this.draft = new DashboardSetupDraft(owner, DAY, { latest, todayEntry }, REVIEW_STEP);
        this.draft.values.set({ ...PROFILE, weightKg: WEIGHT, customCalories: null });
        TestBed.configureTestingModule({
            providers: [
                DashboardSetupSaveFacade,
                { provide: UserService, useValue: { user: this.user, update: this.updateProfile } },
                { provide: PROFILE_GOAL_ACTIONS, useValue: { updateGoals: this.updateGoals } },
                { provide: WEIGHT_MEASUREMENT_ACTIONS, useValue: { save: this.saveWeight } },
                { provide: FdUiToastService, useValue: this.toast },
                { provide: TranslateService, useValue: { instant: (key: string): string => key } },
            ],
        });
        this.writer = TestBed.inject(DashboardSetupSaveFacade);
        this.invalidation = TestBed.inject(NutritionDataInvalidationService);
    }
}

describe('DashboardSetupSaveFacade', () => {
    it('saves only reviewed nutrition targets, the first measurement and then the profile with the current layouts', async () => {
        const { writer, draft, user, updateGoals, saveWeight, updateProfile, toast, invalidation } = new SetupWriterHarness();
        const layout = { web: ['summary', 'meals'], mobile: ['hydration', 'summary'] };
        user.set({ ...ACCOUNT, dashboardLayout: layout });

        await expect(writer.applyAsync(draft, CALORIES)).resolves.toBe(true);
        expect(updateGoals).toHaveBeenCalledWith({
            expectedRevision: 'reviewed-revision',
            dailyCalorieTarget: CALORIES,
            proteinTarget: 159.15,
            fatTarget: 70.73,
            carbTarget: 212.2,
        });
        expect(updateGoals).toHaveBeenCalledBefore(saveWeight);
        expect(saveWeight).toHaveBeenCalledWith({ date: MIDNIGHT, weightKg: WEIGHT }, null);
        expect(saveWeight).toHaveBeenCalledBefore(updateProfile);
        expect(updateProfile).toHaveBeenCalledWith({
            ...PROFILE,
            birthDate: new Date('1994-05-18T00:00:00.000Z'),
            activityLevel: 'Moderate',
            dashboardLayout: { ...layout, setupHintDismissed: true },
        });
        expect(invalidation.dashboardVersion()).toBe(1);
        expect(invalidation.statisticsVersion()).toBe(1);
        expect(toast.success).toHaveBeenCalledWith('DASHBOARD.GUIDE.SAVED');
        expect(writer.busy()).toBe(false);
    });

    it('preserves the original id and revision when correcting the measurement for today', async () => {
        const previous = { ...ENTRY, weightKg: 64.5 };
        const { writer, draft, saveWeight } = new SetupWriterHarness(previous, previous);
        await expect(writer.applyAsync(draft, CALORIES)).resolves.toBe(true);
        expect(saveWeight).toHaveBeenCalledWith({ date: MIDNIGHT, weightKg: WEIGHT }, previous);
    });

    it('creates a new entry for a changed historical weight when custom calories follow the profile step', async () => {
        const { writer, draft, saveWeight, updateProfile } = new SetupWriterHarness({ date: '2026-12-27', weightKg: 65 });
        draft.mode.set('custom');
        draft.values.update(values => ({ ...values, customCalories: CUSTOM }));
        await expect(writer.applyAsync(draft, CUSTOM)).resolves.toBe(true);
        expect(saveWeight).toHaveBeenCalledWith({ date: MIDNIGHT, weightKg: WEIGHT }, null);
        expect(updateProfile).toHaveBeenCalledWith(expect.objectContaining({ gender: PROFILE.gender, heightCm: PROFILE.heightCm }));
    });

    it.each([
        { latest: ENTRY, today: ENTRY },
        { latest: { date: '2026-12-27', weightKg: WEIGHT }, today: null },
    ])('does not resubmit unchanged measurements or profile fields from $latest.date', async ({ latest, today }) => {
        const owner = { ...ACCOUNT, ...PROFILE, birthDate: calendarDate('1994-05-18T00:00:00Z') };
        const { writer, draft, saveWeight, updateProfile } = new SetupWriterHarness(latest, today, owner);
        await expect(writer.applyAsync(draft, CALORIES)).resolves.toBe(true);
        expect(saveWeight).not.toHaveBeenCalled();
        expect(updateProfile).toHaveBeenCalledWith({ dashboardLayout: COMPLETED.dashboardLayout });
    });

    it('omits profile and weight fields when choosing manual setup even after entering values', async () => {
        const { writer, draft, updateGoals, saveWeight, updateProfile } = new SetupWriterHarness();
        draft.skipped.set(true);
        draft.mode.set('custom');
        draft.values.update(values => ({ ...values, customCalories: CUSTOM }));
        await expect(writer.applyAsync(draft, CUSTOM)).resolves.toBe(true);
        expect(updateGoals).toHaveBeenCalledWith({
            expectedRevision: 'reviewed-revision',
            dailyCalorieTarget: CUSTOM,
            proteinTarget: 150,
            fatTarget: 66.67,
            carbTarget: 200,
        });
        expect(saveWeight).not.toHaveBeenCalled();
        expect(updateProfile).toHaveBeenCalledWith({ dashboardLayout: COMPLETED.dashboardLayout });
    });
});

describe('DashboardSetupSaveFacade retries', () => {
    it('guards repeated confirmation while the goals response is pending', async () => {
        const { writer, draft, updateGoals, saveWeight, updateProfile } = new SetupWriterHarness();
        const pending = new Subject<GoalsResponse>();
        updateGoals.mockReturnValueOnce(pending);
        const save = writer.applyAsync(draft, CALORIES);
        await expect(writer.applyAsync(draft, CALORIES)).resolves.toBe(false);
        expect(writer.busy()).toBe(true);
        expect(updateGoals).toHaveBeenCalledOnce();
        expect(saveWeight).not.toHaveBeenCalled();
        pending.next(GOALS);
        await expect(save).resolves.toBe(true);
        expect(saveWeight).toHaveBeenCalledOnce();
        expect(updateProfile).toHaveBeenCalledOnce();
    });

    it.each([of(null), throwError(() => new Error('conflict'))])(
        'stops before weight on a rejected goals update and allows retry (case %#)',
        async failure => {
            const { writer, draft, updateGoals, saveWeight, updateProfile, toast, invalidation } = new SetupWriterHarness();
            updateGoals.mockReturnValueOnce(failure);
            await expect(writer.applyAsync(draft, CALORIES)).resolves.toBe(false);
            expect(saveWeight).not.toHaveBeenCalled();
            expect(updateProfile).not.toHaveBeenCalled();
            expect(invalidation.dashboardVersion()).toBe(0);
            expect(toast.error).toHaveBeenCalledWith('DASHBOARD.GUIDE.GOALS_ERROR');
            expect(writer.busy()).toBe(false);
            await expect(writer.applyAsync(draft, CALORIES)).resolves.toBe(true);
            expect(updateGoals).toHaveBeenCalledTimes(2);
        },
    );

    it('retries a failed weight write without replaying the confirmed goals or accepting a different target', async () => {
        const { writer, draft, updateGoals, saveWeight, updateProfile, toast, invalidation } = new SetupWriterHarness();
        saveWeight.mockReturnValueOnce(throwError(() => new Error('offline')));
        await expect(writer.applyAsync(draft, CALORIES)).resolves.toBe(false);
        expect(updateProfile).not.toHaveBeenCalled();
        expect(invalidation.dashboardVersion()).toBe(1);
        expect(toast.error).toHaveBeenCalledWith('DASHBOARD.GUIDE.WEIGHT_ERROR');
        await expect(writer.applyAsync(draft, CUSTOM)).resolves.toBe(false);
        expect(saveWeight).toHaveBeenCalledOnce();
        await expect(writer.applyAsync(draft, CALORIES)).resolves.toBe(true);
        expect(updateGoals).toHaveBeenCalledOnce();
        expect(saveWeight).toHaveBeenCalledTimes(2);
        expect(updateProfile).toHaveBeenCalledOnce();
    });

    it.each([of(null), of(ACCOUNT), throwError(() => new Error('offline'))])(
        'resumes only the unconfirmed profile write (case %#)',
        async failure => {
            const { writer, draft, updateGoals, saveWeight, updateProfile, toast } = new SetupWriterHarness();
            updateProfile.mockReturnValueOnce(failure);
            await expect(writer.applyAsync(draft, CALORIES)).resolves.toBe(false);
            expect(toast.success).not.toHaveBeenCalled();
            expect(toast.error).toHaveBeenCalledWith('DASHBOARD.GUIDE.PROFILE_ERROR');
            await expect(writer.applyAsync(draft, CALORIES)).resolves.toBe(true);
            expect(updateGoals).toHaveBeenCalledOnce();
            expect(saveWeight).toHaveBeenCalledOnce();
            expect(updateProfile).toHaveBeenCalledTimes(2);
            expect(toast.success).toHaveBeenCalledOnce();
        },
    );
});

describe('DashboardSetupSaveFacade session ownership', () => {
    it('does not notify the new account when the previous goals request fails', async () => {
        const { writer, user, draft, updateGoals, saveWeight, toast } = new SetupWriterHarness();
        const pending = new Subject<GoalsResponse>();
        updateGoals.mockReturnValueOnce(pending);
        const saving = writer.applyAsync(draft, CALORIES);
        user.set(OTHER_ACCOUNT);
        pending.error(new Error('offline'));
        await expect(saving).resolves.toBe(false);
        expect(writer.busy()).toBe(false);
        expect(toast.error).not.toHaveBeenCalled();
        expect(saveWeight).not.toHaveBeenCalled();
    });

    it('keeps the confirmed goal but blocks a missing measurement before updating the profile', async () => {
        const { writer, draft, saveWeight, updateProfile, toast } = new SetupWriterHarness();
        draft.values.update(values => ({ ...values, weightKg: null }));
        await expect(writer.applyAsync(draft, CALORIES)).resolves.toBe(false);
        expect(draft.appliedCalories()).toBe(CALORIES);
        expect(saveWeight).not.toHaveBeenCalled();
        expect(updateProfile).not.toHaveBeenCalled();
        expect(toast.error).toHaveBeenCalledWith('DASHBOARD.GUIDE.WEIGHT_ERROR');
    });

    it('refuses a draft from a previous account before making requests', async () => {
        const { writer, draft, user, updateGoals } = new SetupWriterHarness();
        user.set(OTHER_ACCOUNT);
        await expect(writer.applyAsync(draft, CALORIES)).resolves.toBe(false);
        expect(updateGoals).not.toHaveBeenCalled();
    });

    it('prevents subsequent writes and notifications when the account changes during goals confirmation', async () => {
        const { writer, draft, user, updateGoals, saveWeight, updateProfile, toast, invalidation } = new SetupWriterHarness();
        const pending = new Subject<GoalsResponse>();
        updateGoals.mockReturnValueOnce(pending);
        const save = writer.applyAsync(draft, CALORIES);
        user.set(OTHER_ACCOUNT);
        pending.next(GOALS);
        await expect(save).resolves.toBe(false);
        expect(saveWeight).not.toHaveBeenCalled();
        expect(updateProfile).not.toHaveBeenCalled();
        expect(invalidation.dashboardVersion()).toBe(0);
        expect(toast.error).not.toHaveBeenCalled();
    });

    it('stops before the profile write when signing out during measurement confirmation', async () => {
        const { writer, draft, user, saveWeight, updateProfile, toast } = new SetupWriterHarness();
        saveWeight.mockImplementationOnce(() => {
            user.set(null);
            return of(ENTRY);
        });
        await expect(writer.applyAsync(draft, CALORIES)).resolves.toBe(false);
        expect(saveWeight).toHaveBeenCalledOnce();
        expect(updateProfile).not.toHaveBeenCalled();
        expect(toast.error).not.toHaveBeenCalled();
    });

    it('ignores a previous session’s profile response even when the server confirmed completion', async () => {
        const { writer, draft, user, updateProfile, toast, invalidation } = new SetupWriterHarness();
        updateProfile.mockImplementationOnce(() => {
            user.set(OTHER_ACCOUNT);
            return of(COMPLETED);
        });
        await expect(writer.applyAsync(draft, CALORIES)).resolves.toBe(false);
        expect(updateProfile).toHaveBeenCalledOnce();
        expect(toast.success).not.toHaveBeenCalled();
        expect(toast.error).not.toHaveBeenCalled();
        expect(invalidation.dashboardVersion()).toBe(0);
    });
});
