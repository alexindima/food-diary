import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../testing/async-testing';
import { ProfileMeasurementsService } from '../../../shared/api/profile-measurements.service';
import type { GoalsResponse } from '../../../shared/models/goals.data';
import { NutritionDataInvalidationService } from '../../../shared/state/nutrition-data-invalidation.service';
import { GoalsService } from '../api/goals.service';
import { GoalsFacade } from './goals.facade';

const SAVED_CALORIES = 2100;
const SAVED_PROTEIN = 150;
const SAVED_FATS = 70;
const SAVED_CARBS = 180;
const SAVED_FIBER = 30;
const SAVED_WATER = 2200;
const SAVED_WEIGHT = 72;
const SAVED_WAIST = 80;
const SAVED_MANUAL_WATER = 2400;
const FAILED_MANUAL_WATER = 2210;
const LATEST_MANUAL_WATER = 2220;

let facade: GoalsFacade;
const measurements = {
    getLatestWeight: vi.fn<ProfileMeasurementsService['getLatestWeight']>(),
    getLatestWaist: vi.fn<ProfileMeasurementsService['getLatestWaist']>(),
};
let goalsService: {
    getGoalsStrict: ReturnType<typeof vi.fn>;
    updateGoalsStrict: ReturnType<typeof vi.fn<GoalsService['updateGoalsStrict']>>;
};
let toastService: { error: ReturnType<typeof vi.fn>; success: ReturnType<typeof vi.fn> };

let reportChange: ReturnType<typeof vi.fn<NutritionDataInvalidationService['reportGoalMutation']>>;

describe('GoalsFacade', () => {
    beforeEach(() => {
        measurements.getLatestWeight.mockReset().mockReturnValue(of(null));
        measurements.getLatestWaist.mockReset().mockReturnValue(of(null));
        goalsService = {
            getGoalsStrict: vi.fn().mockReturnValue(
                of({
                    dailyCalorieTarget: SAVED_CALORIES,
                    calorieCyclingEnabled: false,
                    proteinTarget: SAVED_PROTEIN,
                    fatTarget: SAVED_FATS,
                    carbTarget: SAVED_CARBS,
                    fiberTarget: SAVED_FIBER,
                    waterGoal: SAVED_WATER,
                    desiredWeightKg: SAVED_WEIGHT,
                    desiredWaistCm: SAVED_WAIST,
                }),
            ),
            updateGoalsStrict: vi.fn<GoalsService['updateGoalsStrict']>().mockReturnValue(of({ calorieCyclingEnabled: false })),
        };
        toastService = {
            error: vi.fn(),
            success: vi.fn(),
        };

        reportChange = vi.fn<NutritionDataInvalidationService['reportGoalMutation']>();
        TestBed.configureTestingModule({
            providers: [
                GoalsFacade,
                { provide: GoalsService, useValue: goalsService },
                { provide: ProfileMeasurementsService, useValue: measurements },
                { provide: FdUiToastService, useValue: toastService },
                { provide: NutritionDataInvalidationService, useValue: { reportGoalMutation: reportChange } },
                {
                    provide: TranslateService,
                    useValue: {
                        instant: vi.fn((key: string) => key),
                    },
                },
            ],
        });

        facade = TestBed.inject(GoalsFacade);
    });

    registerLoadTests();
    it('keeps goals available while measurements load and after a partial failure', async () => {
        const waist = new Subject<number | null>();
        measurements.getLatestWeight.mockReturnValueOnce(of(SAVED_WEIGHT));
        measurements.getLatestWaist.mockReturnValueOnce(waist);
        facade.initialize();
        await settleReadAsync();

        expect(waist.observed).toBe(true);
        expect(facade.currentBody()).toEqual({ weight: SAVED_WEIGHT, waist: null });
        expect(facade.isLoadingGoals()).toBe(false);
        waist.error(new Error('waist unavailable'));
        await settleReadAsync();

        expect(facade.currentBody()).toEqual({ weight: SAVED_WEIGHT, waist: null });
        expect(facade.bodyTargetValues().waist).toBe(SAVED_WAIST);
        expect(facade.hasLoadError()).toBe(false);
        measurements.getLatestWeight.mockReturnValueOnce(throwError(() => new Error('weight unavailable')));
        measurements.getLatestWaist.mockReturnValueOnce(of(SAVED_WAIST));
        facade.reload();
        await settleReadAsync();

        expect(facade.currentBody()).toEqual({ weight: null, waist: SAVED_WAIST });
        expect(facade.hasLoadError()).toBe(false);
    });
    it('skips an obsolete goal response delivered before the replacement read starts', async () => {
        const old = new Subject<GoalsResponse>();
        goalsService.getGoalsStrict.mockReturnValueOnce(old);
        facade.initialize();
        TestBed.tick();
        expect(old.observed).toBe(true);

        facade.initialize();
        old.next({ waterGoal: FAILED_MANUAL_WATER, calorieCyclingEnabled: false });
        old.complete();
        expect(facade.waterValue()).toBe(0);

        await settleReadAsync();
        expect(facade.waterValue()).toBe(SAVED_WATER);
    });
    registerMacroProjectionTests();
    registerManualSaveTests();
});

async function settleReadAsync(): Promise<void> {
    TestBed.tick();
    await waitForAsyncTasksAsync();
}

function registerMacroProjectionTests(): void {
    it.each([
        { target: 15, value: 15, percent: 19, accent: 'var(--fd-color-primary-600)' },
        { target: 40, value: 40, percent: 50, accent: 'var(--fd-color-green-500)' },
        { target: 55, value: 55, percent: 69, accent: 'var(--fd-color-amber-500)' },
        { target: 120, value: 120, percent: 100, accent: 'var(--fd-color-danger)' },
    ])('retains inclusive fiber zones and the displayed gradient at $target g', ({ target, value, percent, accent }) => {
        goalsService.getGoalsStrict.mockReturnValueOnce(of({ fiberTarget: target, calorieCyclingEnabled: false } satisfies GoalsResponse));
        facade.initialize();
        TestBed.tick();

        const fiber = facade.macroStates().find(macro => macro.key === 'fiber');
        expect(fiber).toMatchObject({
            value,
            percent,
            accent,
            gradient:
                'linear-gradient(90deg, ' +
                'color-mix(in srgb, var(--fd-color-primary-600) 16%, transparent) 0% 18.75%, ' +
                'color-mix(in srgb, var(--fd-color-green-500) 16%, transparent) 18.75% 50%, ' +
                'color-mix(in srgb, var(--fd-color-amber-500) 16%, transparent) 50% 68.75%, ' +
                'color-mix(in srgb, var(--fd-color-danger) 16%, transparent) 68.75% 100%)',
        });
    });

    it('preserves fractional goals and targets above the display ranges', () => {
        const goals = {
            dailyCalorieTarget: 5100.5,
            proteinTarget: 250.5,
            fatTarget: 165.25,
            carbTarget: 500.5,
            fiberTarget: 81.5,
            waterGoal: 5500,
            calorieCyclingEnabled: false,
        } satisfies GoalsResponse;
        goalsService.getGoalsStrict.mockReturnValueOnce(of(goals));
        facade.initialize();
        TestBed.tick();

        expect(facade.calorieTarget()).toBe(goals.dailyCalorieTarget);
        expect(facade.waterValue()).toBe(goals.waterGoal);
        expect(facade.macroStates().map(macro => macro.value)).toEqual([
            goals.proteinTarget,
            goals.fatTarget,
            goals.carbTarget,
            goals.fiberTarget,
        ]);
    });
}

function registerLoadTests(): void {
    describe('loading', () => {
        it('loads saved goals on initialize', () => {
            facade.initialize();
            TestBed.tick();

            expect(goalsService.getGoalsStrict).toHaveBeenCalledTimes(1);
            expect(facade.calorieTarget()).toBe(SAVED_CALORIES);
            expect(facade.macroValues()).toEqual({
                protein: SAVED_PROTEIN,
                fats: SAVED_FATS,
                carbs: SAVED_CARBS,
                fiber: SAVED_FIBER,
            });
            expect(facade.waterValue()).toBe(SAVED_WATER);
            expect(facade.bodyTargetValues()).toEqual({
                weight: SAVED_WEIGHT,
                waist: SAVED_WAIST,
            });
        });

        it('clears loaded numeric goals when backend returns null values', async () => {
            facade.initialize();
            await settleReadAsync();
            goalsService.getGoalsStrict.mockReturnValueOnce(
                of({
                    dailyCalorieTarget: null,
                    proteinTarget: null,
                    fatTarget: null,
                    carbTarget: null,
                    fiberTarget: null,
                    waterGoal: null,
                    desiredWeightKg: null,
                    desiredWaistCm: null,
                    calorieCyclingEnabled: false,
                }),
            );

            facade.reload();
            await settleReadAsync();

            expect(facade.calorieTarget()).toBe(0);
            expect(facade.macroValues()).toEqual({
                protein: 0,
                fats: 0,
                carbs: 0,
                fiber: 0,
            });
            expect(facade.waterValue()).toBe(0);
            expect(facade.bodyTargetValues()).toEqual({
                weight: 0,
                waist: 0,
            });
        });

        it('keeps existing goals and marks load error when reload fails', async () => {
            facade.initialize();
            await settleReadAsync();
            goalsService.getGoalsStrict.mockReturnValueOnce(throwError(() => new Error('load failed')));

            facade.reload();
            await settleReadAsync();

            expect(facade.hasLoadError()).toBe(true);
            expect(facade.calorieTarget()).toBe(SAVED_CALORIES);
            expect(facade.macroValues()).toEqual({
                protein: SAVED_PROTEIN,
                fats: SAVED_FATS,
                carbs: SAVED_CARBS,
                fiber: SAVED_FIBER,
            });
            expect(facade.waterValue()).toBe(SAVED_WATER);
            expect(facade.bodyTargetValues()).toEqual({
                weight: SAVED_WEIGHT,
                waist: SAVED_WAIST,
            });
        });
    });
}

function registerManualSaveTests(): void {
    it('leaves the previous plan intact and reports conflicts without a retry action', async () => {
        facade.initialize();
        await settleReadAsync();
        goalsService.updateGoalsStrict.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict })));
        expect(await facade.saveAsync({ waterGoal: SAVED_MANUAL_WATER }, vi.fn())).toBe(false);
        expect(toastService.error).toHaveBeenCalledExactlyOnceWith('GOALS_PAGE.CONFLICT', { duration: 0 });
        expect(facade.waterValue()).toBe(SAVED_WATER);
        expect(reportChange).not.toHaveBeenCalled();
    });
    describe('manual save', () => {
        it.each(['error', 'null'] as const)('keeps the latest manual save after a previous %s response', async failure => {
            facade.initialize();
            await settleReadAsync();
            const failedResponse = failure === 'error' ? throwError(() => new Error('save failed')) : of(null);
            const dismiss = vi.fn();
            toastService.error.mockReturnValueOnce({ dismiss });
            goalsService.updateGoalsStrict
                .mockReturnValueOnce(failedResponse)
                .mockReturnValueOnce(of({ waterGoal: LATEST_MANUAL_WATER, calorieCyclingEnabled: false }));

            expect(await facade.saveAsync({ waterGoal: FAILED_MANUAL_WATER })).toBe(false);
            expect(toastService.error).toHaveBeenCalledExactlyOnceWith('GOALS_PAGE.STATUS_ERROR');
            expect(facade.waterValue()).toBe(SAVED_WATER);
            expect(reportChange).not.toHaveBeenCalled();
            expect(await facade.saveAsync({ waterGoal: LATEST_MANUAL_WATER })).toBe(true);
            expect(dismiss).toHaveBeenCalledOnce();

            expect(goalsService.updateGoalsStrict.mock.calls).toEqual([
                [{ waterGoal: FAILED_MANUAL_WATER }],
                [{ waterGoal: LATEST_MANUAL_WATER }],
            ]);
            expect(facade.waterValue()).toBe(LATEST_MANUAL_WATER);
            expect(reportChange).toHaveBeenCalledOnce();
            expect(toastService.success).not.toHaveBeenCalled();
            expect(facade.isSavingGoals()).toBe(false);
        });

        it('applies the normalized server response when a manual save succeeds', async () => {
            facade.initialize();
            await settleReadAsync();
            const pending = new Subject<GoalsResponse>();
            goalsService.updateGoalsStrict.mockReturnValueOnce(pending);
            const saved = facade.saveAsync({ dailyCalorieTarget: SAVED_CALORIES, waterGoal: SAVED_MANUAL_WATER });
            expect(facade.isSavingGoals()).toBe(true);
            expect(facade.waterValue()).toBe(SAVED_WATER);

            pending.next({
                dailyCalorieTarget: SAVED_CALORIES,
                proteinTarget: SAVED_PROTEIN,
                fatTarget: SAVED_FATS,
                carbTarget: SAVED_CARBS,
                fiberTarget: SAVED_FIBER,
                waterGoal: LATEST_MANUAL_WATER,
                desiredWeightKg: SAVED_WEIGHT,
                desiredWaistCm: null,
                calorieCyclingEnabled: false,
            });
            pending.complete();

            expect(await saved).toBe(true);
            expect(facade.waterValue()).toBe(LATEST_MANUAL_WATER);
            expect(facade.bodyTargetValues()).toEqual({ weight: SAVED_WEIGHT, waist: 0 });
            expect(facade.isSavingGoals()).toBe(false);
            expect(toastService.success).not.toHaveBeenCalled();
        });

        it.each([true, false])('settles a submitted save after its owner is destroyed, success=%s', async success => {
            facade.initialize();
            const pending = new Subject<GoalsResponse | null>();
            goalsService.updateGoalsStrict.mockReturnValueOnce(pending);
            const saved = facade.saveAsync({ waterGoal: LATEST_MANUAL_WATER });

            TestBed.resetTestingModule();
            expect(pending.observed).toBe(true);
            pending.next(success ? { waterGoal: LATEST_MANUAL_WATER, calorieCyclingEnabled: false } : null);
            pending.complete();

            expect(await saved).toBe(success);
            expect(reportChange).toHaveBeenCalledTimes(success ? 1 : 0);
            expect(toastService.success).not.toHaveBeenCalled();
            expect(toastService.error).not.toHaveBeenCalled();
        });
    });
}
