import { type Signal, signal, type WritableSignal } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { UnsavedChangesService } from '../../../services/unsaved-changes.service';
import { PROTEIN_CALORIES_PER_GRAM } from '../../../shared/lib/nutrition.constants';
import type { DayCalorieKey } from '../../../shared/models/goals.data';
import { CurrentLocalDayService } from '../../../shared/platform/current-local-day.service';
import { ViewportService } from '../../../shared/platform/viewport.service';
import { GoalPresetPreference } from '../lib/goal-preset-preference';
import { GoalsFacade, MACRO_PRESETS, type MacroPresetCatalog } from '../lib/goals.facade';
import { createDayCalories } from '../lib/goals-state.mapper';
import { GoalsEditorComponent } from './goals-editor/goals-editor';
import { GoalsPageComponent } from './goals-page';

const CALORIE_TARGET = 2100;
const GOAL_CARD_COUNT = 4;
const NUTRIENT_COUNT = 4;
const WATER_TARGET = 2200;
const BODY_WEIGHT = 72;
const FIBER_TARGET = 30;
const PROTEIN_TARGET = 150;
const RETRY_WATER_TARGET = 2500;
const NEWER_WATER_TARGET = 3000;
const EDITED_CALORIE_TARGET = 2500;

let facade: GoalsFacadeMock;

describe('GoalsPageComponent loading', () => {
    beforeEach(setupGoalsPageAsync);

    it('keeps the same editor through a refresh and a failed retry', () => {
        const fixture = createComponent();
        const host = fixture.nativeElement as HTMLElement;
        const editor = getEditor(fixture);
        facade.isLoadingGoals.set(true);
        fixture.detectChanges();
        expect(getEditor(fixture)).toBe(editor);
        expect(host.querySelector('[aria-busy="true"] fd-goals-editor')).toBeInstanceOf(HTMLElement);
        expect(host.querySelector('fd-page-skeleton')).toBeNull();
        facade.isLoadingGoals.set(false);
        facade.hasLoadError.set(true);
        fixture.detectChanges();
        expect(host.querySelector('fd-error-state')).toBeInstanceOf(HTMLElement);
        expect(getEditor(fixture)).toBe(editor);
    });

    it('reserves the editor layout without controls until goals arrive', () => {
        facade.hasLoadedGoals.set(false);
        facade.isLoadingGoals.set(true);
        const fixture = createComponent();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelectorAll('fd-page-skeleton fd-ui-card')).toHaveLength(GOAL_CARD_COUNT);
        expect(host.querySelectorAll('fd-page-skeleton .orbit > [data-key]')).toHaveLength(NUTRIENT_COUNT);
        expect(host.querySelector('fd-page-skeleton .orbit__ring')).toBeInstanceOf(HTMLElement);
        expect(host.querySelector('fd-goals-editor, fd-page-skeleton :is(input, button)')).toBeNull();

        facade.hasLoadedGoals.set(true);
        facade.isLoadingGoals.set(false);
        fixture.detectChanges();
        expect(host.querySelector('fd-page-skeleton')).toBeNull();
        expect(getEditor(fixture).calories()).toBe(CALORIE_TARGET);
    });
});

describe('GoalsPageComponent', () => {
    beforeEach(setupGoalsPageAsync);

    it('initializes goals and renders the editor as the only goals form', () => {
        const fixture = createComponent();

        expect(facade.initialize).toHaveBeenCalledTimes(1);
        expect(getEditor(fixture).calories()).toBe(CALORIE_TARGET);
        const element = fixture.nativeElement as HTMLElement;
        expect(element.querySelector('fd-goals-calorie-card')).toBeNull();
        expect(element.querySelector('fd-goals-macros-card')).toBeNull();
    });

    it('renders load error and delegates retry', () => {
        facade.hasLoadedGoals.set(false);
        facade.hasLoadError.set(true);
        const fixture = createComponent();

        fixture.debugElement.query(By.css('fd-error-state')).triggerEventHandler('retry');

        expect(facade.reload).toHaveBeenCalledTimes(1);
    });

    it('delegates editor save to the facade', () => {
        const fixture = createComponent();
        const request = { dailyCalorieTarget: CALORIE_TARGET };

        void getEditor(fixture).saveRequest()(request, vi.fn());

        expect(facade.saveAsync).toHaveBeenCalledWith(request, expect.any(Function));
    });
});

describe('GoalsPageComponent current day', () => {
    beforeEach(setupGoalsPageAsync);

    it.each([0, CALORIE_TARGET])('keeps the %s kcal target out of the header while retaining tour help', calories => {
        facade.calorieTarget.set(calories);
        const host = createComponent().nativeElement as HTMLElement;
        const header = host.querySelector('fd-page-header');

        expect(header?.querySelector('[data-tour-id="goals-tour-help"]')).toBeInstanceOf(HTMLElement);
        expect(header?.textContent).not.toContain('GOALS_PAGE.WEEK.TODAY');
        expect(header?.textContent).not.toContain('GENERAL.UNITS.KCAL');
    });

    it('follows the local weekday and unsaved schedule across midnight without changing the base target', () => {
        const today = signal(new Date('2023-12-31T23:59:59'));
        TestBed.overrideProvider(CurrentLocalDayService, { useValue: { today } });
        facade.calorieCyclingEnabled.set(true);
        facade.dayCalories.set({ ...createDayCalories(CALORIE_TARGET), sundayCalories: 0 });
        const fixture = createComponent();
        const editor = getEditor(fixture);
        const host = fixture.nativeElement as HTMLElement;
        const selected = (): HTMLInputElement | null => host.querySelector('fd-goals-cycling-day:not([hidden]) input');

        expect(selected()?.id).toBe('goals-editor-cycling-sundayCalories');
        expect(selected()?.valueAsNumber).toBe(0);
        editor['updateDayCalories']({ key: 'mondayCalories', value: EDITED_CALORIE_TARGET });
        fixture.detectChanges();
        expect(selected()?.valueAsNumber).toBe(0);

        today.set(new Date('2024-01-01T00:00:00'));
        fixture.detectChanges();
        expect(selected()?.id).toBe('goals-editor-cycling-mondayCalories');
        expect(selected()?.valueAsNumber).toBe(EDITED_CALORIE_TARGET);
        expect(editor['draft']().calories).toBe(CALORIE_TARGET);
        editor['updateCycling'](false);
        fixture.detectChanges();
        expect(selected()).toBeNull();
        expect(host.querySelector<HTMLInputElement>('#goals-editor-calories')?.valueAsNumber).toBe(CALORIE_TARGET);
        expect(facade.saveAsync).not.toHaveBeenCalled();
    });

    it('uses the current draft for today and restores the saved Friday target on discard', () => {
        const today = signal(new Date('2026-12-25T00:01:00'));
        TestBed.overrideProvider(CurrentLocalDayService, { useValue: { today } });
        facade.calorieCyclingEnabled.set(true);
        facade.dayCalories.set({ ...createDayCalories(CALORIE_TARGET), fridayCalories: EDITED_CALORIE_TARGET });
        const fixture = createComponent();
        const editor = getEditor(fixture);
        const host = fixture.nativeElement as HTMLElement;
        const selected = host.querySelector<HTMLInputElement>('fd-goals-cycling-day:not([hidden]) input');

        expect(selected?.id).toBe('goals-editor-cycling-fridayCalories');
        expect(selected?.valueAsNumber).toBe(EDITED_CALORIE_TARGET);
        editor['updateDayCalories']({ key: 'fridayCalories', value: 0 });
        fixture.detectChanges();
        expect(selected?.valueAsNumber).toBe(0);
        editor['discard']();
        fixture.detectChanges();
        expect(selected?.valueAsNumber).toBe(EDITED_CALORIE_TARGET);
    });
});

describe('GoalsPageComponent weekly preview', () => {
    beforeEach(setupGoalsPageAsync);

    it('retains the selected day grams while viewing percentages and editing the base, including a zero day', () => {
        facade.calorieCyclingEnabled.set(true);
        facade.scaleMacrosWithCalories.set(true);
        const weekdayCalories = 2000;
        facade.dayCalories.set({ ...createDayCalories(weekdayCalories), sundayCalories: 0 });
        const fixture = createComponent();
        const editor = getEditor(fixture);
        const host = fixture.nativeElement as HTMLElement;
        const grams = (): string | undefined => host.querySelector('.day-panel__macros [data-key="protein"] strong')?.textContent;
        // The test profile has only protein and fiber. All 2,000 kcal go to protein.
        editor['selectedKey'].set('mondayCalories');
        editor['setPercentMode'](true);
        fixture.detectChanges();
        expect(grams()).toBe('500');
        editor['toggleBase']();
        fixture.detectChanges();
        expect(grams()).toBe('500');
        editor['selectedKey'].set('sundayCalories');
        fixture.detectChanges();
        expect(grams()).toBe('0');
        expect(facade.saveAsync).not.toHaveBeenCalled();
        editor['updateScaling'](false);
        fixture.detectChanges();
        expect(grams()).toBe(String(PROTEIN_TARGET));
    });
});

describe('GoalsPageComponent calorie cycling', () => {
    beforeEach(setupGoalsPageAsync);

    it.each([CALORIE_TARGET, 0])('initializes an empty cycling week from the %s calorie goal and submits it atomically', async calories => {
        facade.calorieTarget.set(calories);
        facade.dayCalories.set(createDayCalories(0));
        const fixture = createComponent();
        const element = fixture.nativeElement as HTMLElement;
        const toggle = element.querySelector<HTMLButtonElement>('fd-goals-cycling-row button[role="switch"]');
        expect(toggle).not.toBeNull();
        toggle?.click();
        fixture.detectChanges();
        const handler = TestBed.inject(UnsavedChangesService).getHandler();

        const inputs = [...element.querySelectorAll<HTMLInputElement>('fd-goals-cycling-day input')];
        expect(inputs.map(input => Number(input.value))).toEqual(Array.from({ length: 7 }, () => calories));
        expect(handler?.hasChanges()).toBe(true);
        expect(facade.saveAsync).not.toHaveBeenCalled();
        expect(await handler?.save()).toBe(true);
        expect(facade.saveAsync).toHaveBeenCalledWith(
            { calorieCyclingEnabled: true, scaleMacrosWithCalories: true, ...(calories > 0 ? createDayCalories(calories) : {}) },
            expect.any(Function),
        );
    });

    it('initializes cycling from the unsaved calorie draft and discards the initialization with that draft', () => {
        facade.dayCalories.set(createDayCalories(0));
        const fixture = createComponent();
        const editor = getEditor(fixture);
        editor['updateCalories'](EDITED_CALORIE_TARGET);
        editor['updateCycling'](true);
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        const handler = TestBed.inject(UnsavedChangesService).getHandler();

        expect(element.querySelector<HTMLInputElement>('#goals-editor-cycling-mondayCalories')?.value).toBe(String(EDITED_CALORIE_TARGET));
        handler?.discard();
        fixture.detectChanges();
        expect(handler?.hasChanges()).toBe(false);
        expect(element.querySelector('fd-goals-cycling-row button[role="switch"]')?.getAttribute('aria-checked')).toBe('false');
        expect(element.querySelector('fd-goals-cycling-day')).toBeNull();
        expect(facade.saveAsync).not.toHaveBeenCalled();
    });

    it('preserves a previously configured cycling week, including zero calorie days, when cycling is enabled again', async () => {
        const days = { ...createDayCalories(0), mondayCalories: CALORIE_TARGET, sundayCalories: EDITED_CALORIE_TARGET };
        facade.dayCalories.set(days);
        facade.hasSavedWeek.set(true);
        const fixture = createComponent();
        const editor = getEditor(fixture);
        editor['updateCycling'](true);
        editor['updateCycling'](false);
        editor['updateCycling'](true);

        expect(await TestBed.inject(UnsavedChangesService).getHandler()?.save()).toBe(true);
        expect(facade.saveAsync).toHaveBeenCalledWith({ calorieCyclingEnabled: true, ...days }, expect.any(Function));
    });
});

describe('GoalsPageComponent weekly persistence', () => {
    beforeEach(setupGoalsPageAsync);

    it('sends a pending day edit and immediate deactivation together, then restores the edit', async () => {
        facade.calorieCyclingEnabled.set(true);
        const editor = getEditor(createComponent());
        editor['updateDayCalories']({ key: 'saturdayCalories', value: EDITED_CALORIE_TARGET });
        editor['updateCycling'](false);
        await TestBed.inject(UnsavedChangesService).getHandler()?.save();
        expect(facade.saveAsync).toHaveBeenCalledWith(
            { calorieCyclingEnabled: false, saturdayCalories: EDITED_CALORIE_TARGET },
            expect.any(Function),
        );
        editor['updateCycling'](true);
        expect(editor['draft']().dayCalories.saturdayCalories).toBe(EDITED_CALORIE_TARGET);
    });

    it('leaves an explicitly saved zero week intact when re-enabled', () => {
        facade.dayCalories.set(createDayCalories(0));
        facade.hasSavedWeek.set(true);
        const editor = getEditor(createComponent());
        editor['updateCycling'](true);
        expect(editor['draft']().dayCalories).toEqual(createDayCalories(0));
        expect(editor['draft']().scaleMacros).toBe(false);
    });

    it('leaves manually entered days alone when setting the first base', () => {
        facade.calorieTarget.set(0);
        facade.dayCalories.set(createDayCalories(0));
        const editor = getEditor(createComponent());
        editor['updateCycling'](true);
        editor['updateDayCalories']({ key: 'sundayCalories', value: EDITED_CALORIE_TARGET });
        editor['toggleBase']();
        editor['updateCalories'](CALORIE_TARGET);
        expect(editor['draft']().dayCalories).toEqual({ ...createDayCalories(0), sundayCalories: EDITED_CALORIE_TARGET });
    });

    it('keeps an invalid base visible instead of copying it to all days', () => {
        facade.calorieCyclingEnabled.set(true);
        const editor = getEditor(createComponent());
        editor['toggleBase']();
        editor['updateCalories'](-1);
        editor['changeDays']('reset');
        expect(editor['draft']().dayCalories).toEqual(createDayCalories(CALORIE_TARGET));
        expect(editor['dayName']()).toBeNull();
    });
});

describe('GoalsPageComponent nutrition recalculation', () => {
    beforeEach(setupGoalsPageAsync);

    it('keeps scaling off when the user opts out and reopens the plan during the first save', async () => {
        let finish!: (saved: boolean) => void;
        facade.saveAsync.mockReturnValueOnce(
            new Promise<boolean>(resolve => {
                finish = resolve;
            }),
        );
        facade.dayCalories.set(createDayCalories(0));
        const fixture = createComponent();
        const editor = getEditor(fixture);
        const handler = TestBed.inject(UnsavedChangesService).getHandler();
        editor['updateCycling'](true);
        fixture.detectChanges();
        const first = handler?.save();
        const toggle = weeklyScalingSwitch(fixture);
        expect(toggle.getAttribute('aria-checked')).toBe('true');
        toggle.click();
        editor['updateCycling'](false);
        editor['updateCycling'](true);
        const latest = handler?.save();
        expect(facade.saveAsync).toHaveBeenCalledTimes(1);
        finish(true);
        await Promise.all([first, latest]);

        expect(facade.saveAsync).toHaveBeenLastCalledWith({ scaleMacrosWithCalories: false }, expect.any(Function));
        expect(editor['draft']().scaleMacros).toBe(false);
    });

    it('clears an old scaling preference on reactivation if the user removed all energy macros while the plan was off', async () => {
        facade.hasSavedWeek.set(true);
        facade.scaleMacrosWithCalories.set(true);
        facade.macroStates.set([createMacroState('fiber')]);
        const editor = getEditor(createComponent());
        editor['updateCycling'](true);
        expect(editor['draft']().scaleMacros).toBe(false);
        expect(await TestBed.inject(UnsavedChangesService).getHandler()?.save()).toBe(true);
        expect(facade.saveAsync).toHaveBeenCalledWith(
            expect.objectContaining({ calorieCyclingEnabled: true, scaleMacrosWithCalories: false }),
            expect.any(Function),
        );
    });

    it('still defaults to scaling after an initial on-off gesture and an unrelated save', async () => {
        const editor = getEditor(createComponent());
        editor['updateCycling'](true);
        editor['updateCycling'](false);
        editor['updateWater'](NEWER_WATER_TARGET);
        expect(await TestBed.inject(UnsavedChangesService).getHandler()?.save()).toBe(true);
        expect(facade.saveAsync).toHaveBeenCalledWith({ waterGoal: NEWER_WATER_TARGET }, expect.any(Function));
        editor['updateCycling'](true);
        expect(editor['draft']().scaleMacros).toBe(true);
    });

    it('keeps the weekly switch disabled when fiber is the only target', () => {
        facade.macroStates.set([createMacroState('fiber')]);
        const fixture = createComponent();
        getEditor(fixture)['updateCycling'](true);
        fixture.detectChanges();
        const toggle = weeklyScalingSwitch(fixture);
        expect(toggle.disabled).toBe(true);
        expect(toggle.getAttribute('aria-checked')).toBe('false');
    });
});

describe('GoalsPageComponent one-off recalculation', () => {
    beforeEach(setupGoalsPageAsync);

    it('undoes a saved macro correction without rolling back a later water edit', async () => {
        facade.macroStates.update(states => [...states, createMacroState('carbs')]);
        const editor = getEditor(createComponent());
        const handler = TestBed.inject(UnsavedChangesService).getHandler();
        editor['recalculate']('carbs');
        expect(await handler?.save()).toBe(true);
        expect(facade.saveAsync).toHaveBeenCalledWith({ carbTarget: 375 }, expect.any(Function));
        editor['updateWater'](NEWER_WATER_TARGET);
        editor['recalculate']('undo');
        expect(await handler?.save()).toBe(true);
        expect(facade.saveAsync).toHaveBeenLastCalledWith({ carbTarget: 150, waterGoal: NEWER_WATER_TARGET }, expect.any(Function));
        expect(editor['undoNutrition']()).toBeNull();
    });

    it('sets calories from fixed macros only for the selected day', async () => {
        facade.calorieCyclingEnabled.set(true);
        const editor = getEditor(createComponent());
        editor['selectedKey'].set('fridayCalories');
        editor['recalculate']('day');
        expect(await TestBed.inject(UnsavedChangesService).getHandler()?.save()).toBe(true);
        expect(facade.saveAsync).toHaveBeenCalledWith({ fridayCalories: 600 }, expect.any(Function));
    });
});

describe('GoalsPageComponent saving drafts', () => {
    beforeEach(setupGoalsPageAsync);

    it('coalesces stepper edits and writes the most recent confirmed change after the active request', async () => {
        const editor = getEditor(createComponent());
        let completeSave!: (saved: boolean) => void;
        facade.saveAsync.mockReturnValueOnce(
            new Promise<boolean>(resolve => {
                completeSave = resolve;
            }),
        );
        const delay = 500;
        const pause = 300;
        vi.useFakeTimers();
        try {
            editor['updateMacro']({ key: 'protein', value: 155 });
            await vi.advanceTimersByTimeAsync(pause);
            editor['updateMacro']({ key: 'protein', value: 160 });
            await vi.advanceTimersByTimeAsync(delay - 1);
            expect(facade.saveAsync).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(1);
            expect(facade.saveAsync).toHaveBeenCalledWith({ proteinTarget: 160 }, expect.any(Function));
            editor['updateWater'](NEWER_WATER_TARGET);
            await vi.advanceTimersByTimeAsync(1);
            expect(facade.saveAsync).toHaveBeenCalledTimes(1);
            completeSave(true);
            await TestBed.inject(UnsavedChangesService).getHandler()?.pendingAutosave?.();
            expect(facade.saveAsync).toHaveBeenCalledTimes(2);
            expect(facade.saveAsync).toHaveBeenLastCalledWith({ waterGoal: NEWER_WATER_TARGET }, expect.any(Function));
            expect(editor['dirty']()).toBe(false);
        } finally {
            vi.useRealTimers();
        }
    });

    it('edits the selected calorie goal without overwriting the base or rounded day macros', async () => {
        facade.calorieCyclingEnabled.set(true);
        facade.scaleMacrosWithCalories.set(true);
        const editor = getEditor(createComponent());
        editor['selectedKey'].set('sundayCalories');
        editor['updateCalories'](EDITED_CALORIE_TARGET);
        await TestBed.inject(UnsavedChangesService).getHandler()?.save();
        expect(facade.saveAsync).toHaveBeenCalledWith({ sundayCalories: EDITED_CALORIE_TARGET }, expect.any(Function));
        editor['toggleBase']();
        expect(editor['displayCalories']()).toBe(CALORIE_TARGET);
        const newBase = 1800;
        editor['updateCalories'](newBase);
        await TestBed.inject(UnsavedChangesService).getHandler()?.save();
        expect(facade.saveAsync).toHaveBeenLastCalledWith({ dailyCalorieTarget: 1800 }, expect.any(Function));
        editor['toggleBase']();
        expect(editor['displayCalories']()).toBe(EDITED_CALORIE_TARGET);
    });
});

describe('GoalsPageComponent independent autosave', () => {
    beforeEach(setupGoalsPageAsync);
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('keeps an invalid weight visible and retries only the valid edits, including waist', async () => {
        const editor = getEditor(createComponent());
        const handler = TestBed.inject(UnsavedChangesService).getHandler();
        const waist = 82;
        editor['updateBodyTarget']({ key: 'weight', value: null });
        editor['updateBodyTarget']({ key: 'waist', value: waist });
        editor['updateWater'](NEWER_WATER_TARGET);
        facade.saveAsync.mockResolvedValueOnce(false);
        expect(await handler?.save()).toBe(false);
        expect(await handler?.save()).toBe(false);
        expect(facade.saveAsync).toHaveBeenCalledTimes(2);
        expect(facade.saveAsync).toHaveBeenLastCalledWith({ waterGoal: NEWER_WATER_TARGET, desiredWaistCm: waist }, expect.any(Function));
        expect(editor['draft']().invalidBodyTargets.weight).toBe(true);
        expect(handler?.hasChanges()).toBe(true);
        editor['updateBodyTarget']({ key: 'weight', value: BODY_WEIGHT + 1 });
        expect(await handler?.save()).toBe(true);
        expect(facade.saveAsync).toHaveBeenLastCalledWith({ desiredWeightKg: BODY_WEIGHT + 1 }, expect.any(Function));
    });

    it('does not undo a pending water save when the next edit is invalid', async () => {
        const editor = getEditor(createComponent());
        const handler = TestBed.inject(UnsavedChangesService).getHandler();
        let finish!: (saved: boolean) => void;
        facade.saveAsync.mockReturnValueOnce(
            new Promise<boolean>(resolve => {
                finish = resolve;
            }),
        );
        editor['updateWater'](NEWER_WATER_TARGET);
        const saving = handler?.save();
        editor['updateWater'](-1);
        editor['updateCalories'](EDITED_CALORIE_TARGET);
        const latest = handler?.save();
        finish(true);
        await Promise.all([saving, latest]);
        expect(facade.saveAsync).toHaveBeenCalledTimes(2);
        expect(facade.saveAsync).toHaveBeenLastCalledWith({ dailyCalorieTarget: EDITED_CALORIE_TARGET }, expect.any(Function));
        expect(editor['draft']().water).toBe(-1);
        handler?.discard();
        expect(editor['draft']().water).toBe(NEWER_WATER_TARGET);
    });

    it('preserves a finished day edit in the queue when a subsequent value is incomplete', async () => {
        facade.calorieCyclingEnabled.set(true);
        const editor = getEditor(createComponent());
        const handler = TestBed.inject(UnsavedChangesService).getHandler();
        let finish!: (saved: boolean) => void;
        facade.saveAsync.mockReturnValueOnce(
            new Promise<boolean>(resolve => {
                finish = resolve;
            }),
        );
        editor['updateWater'](NEWER_WATER_TARGET);
        const saving = handler?.save();
        editor['updateDayCalories']({ key: 'mondayCalories', value: EDITED_CALORIE_TARGET });
        const queued = handler?.save();
        editor['updateDayCalories']({ key: 'mondayCalories', value: null });
        const invalid = handler?.save();
        finish(true);
        await Promise.all([saving, queued, invalid]);
        expect(facade.saveAsync).toHaveBeenCalledTimes(2);
        expect(facade.saveAsync).toHaveBeenLastCalledWith({ mondayCalories: EDITED_CALORIE_TARGET }, expect.any(Function));
        expect(editor['draft']().incompleteNumbers.has('mondayCalories')).toBe(true);
    });
});

describe('GoalsPageComponent autosave notifications', () => {
    const quietPeriod = 500;
    const duration = 2000;
    beforeEach(setupGoalsPageAsync);
    afterEach(() => {
        vi.useRealTimers();
    });

    it('announces a burst once after the last response and refreshes the same visible toast', async () => {
        const editor = getEditor(createComponent());
        const handler = TestBed.inject(UnsavedChangesService).getHandler();
        const toast = TestBed.inject(FdUiToastService);
        vi.useFakeTimers();
        editor['updateWater'](RETRY_WATER_TARGET);
        await handler?.save();
        await vi.advanceTimersByTimeAsync(quietPeriod - 1);
        let resolveSave!: (saved: boolean) => void;
        facade.saveAsync.mockReturnValueOnce(
            new Promise<boolean>(resolve => {
                resolveSave = resolve;
            }),
        );
        editor['updateWater'](NEWER_WATER_TARGET);
        const save = handler?.save();
        await vi.advanceTimersByTimeAsync(quietPeriod);
        expect(toast.toasts()).toHaveLength(0);
        resolveSave(true);
        await save;
        await vi.advanceTimersByTimeAsync(quietPeriod);
        expect(toast.toasts()).toEqual([expect.objectContaining({ message: 'GOALS_PAGE.STATUS_SAVED', duration })]);
        const id = requiredItem(toast.toasts(), 0).id;
        editor['updateWater'](WATER_TARGET);
        await handler?.save();
        await vi.advanceTimersByTimeAsync(duration);
        expect(toast.toasts()).toEqual([expect.objectContaining({ id, leaving: false })]);
        await vi.advanceTimersByTimeAsync(duration);
        expect(toast.toasts()).toHaveLength(0);
    });

    it('leaves no success notification after a failed save, a partial save or navigation', async () => {
        const fixture = createComponent();
        const editor = getEditor(fixture);
        const handler = TestBed.inject(UnsavedChangesService).getHandler();
        const toast = TestBed.inject(FdUiToastService);
        vi.useFakeTimers();
        editor['updateWater'](RETRY_WATER_TARGET);
        await handler?.save();
        await vi.advanceTimersByTimeAsync(quietPeriod);
        expect(toast.toasts()).toHaveLength(1);
        facade.saveAsync.mockResolvedValueOnce(false);
        editor['updateWater'](NEWER_WATER_TARGET);
        expect(await handler?.save()).toBe(false);
        await vi.advanceTimersByTimeAsync(quietPeriod);
        expect(toast.toasts()).toHaveLength(0);
        editor['updateMacro']({ key: 'protein', value: -1 });
        expect(await handler?.save()).toBe(false);
        await vi.advanceTimersByTimeAsync(quietPeriod);
        expect(toast.toasts()).toHaveLength(0);
        editor['updateMacro']({ key: 'protein', value: 160 });
        expect(await handler?.save()).toBe(true);
        fixture.destroy();
        await vi.advanceTimersByTimeAsync(quietPeriod);
        expect(toast.toasts()).toHaveLength(0);
    });
});

describe('GoalsPageComponent confirmed week changes', () => {
    beforeEach(setupGoalsPageAsync);
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('saves a calorie correction for a day of a plan with no base or explicit days', async () => {
        facade.calorieTarget.set(0);
        facade.calorieCyclingEnabled.set(true);
        facade.dayCalories.set(createDayCalories(0));
        const editor = getEditor(createComponent());
        editor['selectedKey'].set('mondayCalories');
        editor['recalculate']('day');
        expect(await TestBed.inject(UnsavedChangesService).getHandler()?.save()).toBe(true);
        const proteinCalories = 600;
        expect(facade.saveAsync).toHaveBeenCalledWith({ ...createDayCalories(0), mondayCalories: proteinCalories }, expect.any(Function));
    });

    it('keeps scaling consistent with a confirmed zero macro mix even while water is invalid', async () => {
        facade.calorieCyclingEnabled.set(true);
        facade.scaleMacrosWithCalories.set(true);
        const editor = getEditor(createComponent());
        editor['updateWater'](-1);
        editor['updateMacro']({ key: 'protein', value: 0 });
        expect(await TestBed.inject(UnsavedChangesService).getHandler()?.save()).toBe(false);
        expect(facade.saveAsync).toHaveBeenCalledWith({ proteinTarget: 0, scaleMacrosWithCalories: false }, expect.any(Function));
        expect(editor['draft']().scaleMacros).toBe(false);
        expect(editor['draft']().water).toBe(-1);
    });

    it('only announces a copied week after the server acknowledges the retry', async () => {
        facade.calorieCyclingEnabled.set(true);
        facade.dayCalories.set({ ...createDayCalories(CALORIE_TARGET), saturdayCalories: EDITED_CALORIE_TARGET });
        const editor = getEditor(createComponent());
        const handler = TestBed.inject(UnsavedChangesService).getHandler();
        const success = vi.spyOn(TestBed.inject(FdUiToastService), 'success');
        vi.useFakeTimers();
        facade.saveAsync.mockResolvedValueOnce(false);
        editor['selectedKey'].set('saturdayCalories');
        editor['changeDays']('copy');
        expect(success).not.toHaveBeenCalled();
        expect(await handler?.save()).toBe(false);
        expect(success).not.toHaveBeenCalled();
        expect(await handler?.save()).toBe(true);
        expect(facade.saveAsync).toHaveBeenLastCalledWith({ sundayCalories: EDITED_CALORIE_TARGET }, expect.any(Function));
        const feedbackDelay = 1000;
        await vi.advanceTimersByTimeAsync(feedbackDelay);
        expect(success).toHaveBeenCalledExactlyOnceWith('GOALS_PAGE.WEEK.COPIED', expect.any(Object));
    });
});

describe('GoalsPageComponent preset persistence', () => {
    beforeEach(setupGoalsPageAsync);
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('only remembers confirmed changes, including an explicit switch to custom with the same values', async () => {
        const remember = vi.spyOn(GoalPresetPreference.prototype, 'write');
        const editor = getEditor(createComponent());
        const handler = TestBed.inject(UnsavedChangesService).getHandler();
        facade.saveAsync.mockResolvedValueOnce(false);
        editor['updatePreset']('classic');
        expect(await handler?.save()).toBe(false);
        expect(remember).not.toHaveBeenCalled();
        expect(await handler?.save()).toBe(true);
        expect(remember).toHaveBeenCalledWith('classic');
        editor['updatePreset']('custom');
        expect(await handler?.save()).toBe(true);
        expect(remember).toHaveBeenLastCalledWith('custom');
        expect(facade.saveAsync).toHaveBeenCalledTimes(2);
    });

    it('ignores a remembered preset after the saved macro targets have changed elsewhere', () => {
        vi.spyOn(GoalPresetPreference.prototype, 'read').mockReturnValue('classic');
        const editor = getEditor(createComponent());
        expect(editor['draft']().preset).toBe('custom');
        editor['updateCalories'](EDITED_CALORIE_TARGET);
        expect(editor['draft']().macros.protein).toBe(PROTEIN_TARGET);
    });
});

describe('GoalsPageComponent unsaved navigation', () => {
    beforeEach(setupGoalsPageAsync);

    it('keeps the save bar and navigation guard off for unchanged goals and reverted edits', async () => {
        const fixture = createComponent();
        const host = fixture.nativeElement as HTMLElement;
        const editor = getEditor(fixture);
        const handler = TestBed.inject(UnsavedChangesService).getHandler();
        editor['updateWater'](WATER_TARGET);
        fixture.detectChanges();
        expect(handler?.hasChanges()).toBe(false);
        expect(host.querySelector('fd-unsaved-changes-bar')).toBeNull();

        editor['updateWater'](RETRY_WATER_TARGET);
        expect(handler?.hasChanges()).toBe(true);
        editor['updateWater'](WATER_TARGET);
        fixture.detectChanges();
        expect(handler?.hasChanges()).toBe(false);
        expect(host.querySelector('fd-unsaved-changes-bar')).toBeNull();
        expect(await handler?.save()).toBe(true);
        expect(facade.saveAsync).not.toHaveBeenCalled();
    });

    it('ignores automatic day values when cycling is turned back off', () => {
        facade.dayCalories.set(createDayCalories(0));
        const editor = getEditor(createComponent());
        editor['updateCycling'](true);
        editor['updateCycling'](false);
        expect(TestBed.inject(UnsavedChangesService).getHandler()?.hasChanges()).toBe(false);
    });

    it('preserves unsaved goals after failure and permits a successful retry', async () => {
        facade.saveAsync.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
        const fixture = createComponent();
        getEditor(fixture)['updateWater'](RETRY_WATER_TARGET);
        fixture.detectChanges();
        const handler = TestBed.inject(UnsavedChangesService).getHandler();

        expect(await handler?.save()).toBe(false);
        fixture.detectChanges();
        expect(handler?.hasChanges()).toBe(true);
        const element = fixture.nativeElement as HTMLElement;
        expect(element.querySelector('fd-unsaved-changes-bar')).toBeNull();

        expect(await handler?.save()).toBe(true);
        fixture.detectChanges();
        expect(handler?.hasChanges()).toBe(false);
        expect(facade.saveAsync).toHaveBeenCalledTimes(2);
        expect(facade.saveAsync).toHaveBeenLastCalledWith(expect.objectContaining({ waterGoal: RETRY_WATER_TARGET }), expect.any(Function));
    });

    it('waits for saving and retains edits made while the request is pending', async () => {
        let completeSave: (saved: boolean) => void = () => {};
        facade.saveAsync.mockReturnValue(
            new Promise<boolean>(resolve => {
                completeSave = resolve;
            }),
        );
        const fixture = createComponent();
        const editor = getEditor(fixture);
        editor['updateWater'](RETRY_WATER_TARGET);
        const handler = TestBed.inject(UnsavedChangesService).getHandler();
        const firstSave = handler?.save();
        const repeatedSave = handler?.save();
        editor['updateWater'](NEWER_WATER_TARGET);
        completeSave(true);

        expect(await firstSave).toBe(false);
        expect(await repeatedSave).toBe(false);
        expect(handler?.hasChanges()).toBe(true);
        expect(facade.saveAsync).toHaveBeenCalledTimes(1);
    });
});

describe('GoalsPageComponent calorie distribution', () => {
    beforeEach(setupGoalsPageAsync);

    it('leaves the unassigned share of calories visible, without counting fiber', () => {
        const fixture = createComponent();
        const host = fixture.nativeElement as HTMLElement;
        const editor = getEditor(fixture);
        const calories = 2000;
        const protein = 100;
        editor['updateCalories'](calories);
        editor['updateMacro']({ key: 'protein', value: protein });
        fixture.detectChanges();
        const segments = host.querySelectorAll<SVGCircleElement>('.orbit__arc');
        expect(segments).toHaveLength(1);
        const segment = requiredItem(segments, 0);
        expect(segment.getAttribute('stroke-dasharray')).toBe('19.56 100');
        expect(host.textContent).toContain('GOALS_PAGE.BALANCE.REMAINING');
        editor['updateCalories'](protein);
        fixture.detectChanges();
        expect(segment.getAttribute('stroke-dasharray')).toBe('99.56 100');
        expect(host.querySelector('.orbit__excess')?.getAttribute('stroke-dasharray')).toBe('100 100');
        expect(host.textContent).toContain('GOALS_PAGE.BALANCE.EXCESS');
        editor['updateCalories'](0);
        fixture.detectChanges();
        expect(segment.getAttribute('stroke-dasharray')).toBe('0 100');
        expect(host.textContent).toContain('GOALS_PAGE.BALANCE.NO_BASE');
    });
});

describe('GoalsPageComponent numeric validation', () => {
    beforeEach(setupGoalsPageAsync);

    it.each(['calories', 'protein', 'fiber', 'water'])('rejects a negative %s value before saving and permits correction', async field => {
        const fixture = createComponent();
        const element = fixture.nativeElement as HTMLElement;
        const input = element.querySelector<HTMLInputElement>(`#goals-editor-${field}`);
        if (input === null) {
            throw new Error(`Missing ${field} input`);
        }
        input.value = '-1';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        const handler = TestBed.inject(UnsavedChangesService).getHandler();

        expect(await handler?.save()).toBe(false);
        expect(facade.saveAsync).not.toHaveBeenCalled();
        expect(handler?.hasChanges()).toBe(true);
        expect(input.getAttribute('aria-invalid')).toBe('true');
        expect(input.getAttribute('aria-describedby')).toBe(`goals-editor-${field}-error`);
        expect(element.querySelector(`#goals-editor-${field}-error`)).not.toBeNull();
        expect(element.querySelector('fd-unsaved-changes-bar')).toBeNull();

        input.value = '0';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(input.getAttribute('aria-invalid')).toBe('false');
        expect(element.querySelector(`#goals-editor-${field}-error`)).toBeNull();
        expect(await handler?.save()).toBe(true);
        expect(facade.saveAsync).toHaveBeenCalledTimes(1);
    });
});

describe('GoalsPageComponent browser navigation', () => {
    beforeEach(setupGoalsPageAsync);

    it('warns before unloading an edited draft and releases the warning after discard', () => {
        const fixture = createComponent();
        const editor = getEditor(fixture);
        expect(preventsBrowserUnload()).toBe(false);

        editor['updateWater'](RETRY_WATER_TARGET);
        fixture.detectChanges();
        expect(preventsBrowserUnload()).toBe(true);

        TestBed.inject(UnsavedChangesService).getHandler()?.discard();
        fixture.detectChanges();
        expect(preventsBrowserUnload()).toBe(false);
    });

    it('keeps the unload warning while a submitted save is pending even if the draft is discarded', async () => {
        let completeSave: (saved: boolean) => void = () => {};
        facade.saveAsync.mockReturnValueOnce(
            new Promise<boolean>(resolve => {
                completeSave = resolve;
            }),
        );
        const fixture = createComponent();
        getEditor(fixture)['updateWater'](RETRY_WATER_TARGET);
        const handler = TestBed.inject(UnsavedChangesService).getHandler();
        const save = handler?.save();
        facade.isSavingGoals.set(true);
        handler?.discard();
        fixture.detectChanges();

        expect(preventsBrowserUnload()).toBe(true);

        completeSave(true);
        await save;
        facade.isSavingGoals.set(false);
        fixture.detectChanges();
        expect(preventsBrowserUnload()).toBe(false);
    });
});

function preventsBrowserUnload(): boolean {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
}

async function setupGoalsPageAsync(): Promise<void> {
    facade = createFacadeMock();

    await TestBed.configureTestingModule({
        imports: [GoalsPageComponent],
        providers: [provideTranslateTesting()],
    })
        .overrideComponent(GoalsPageComponent, {
            set: { providers: [{ provide: GoalsFacade, useValue: facade }] },
        })
        .compileComponents();
}

function createComponent(): ComponentFixture<GoalsPageComponent> {
    const fixture = TestBed.createComponent(GoalsPageComponent);
    fixture.detectChanges();
    return fixture;
}

function getEditor(fixture: ComponentFixture<GoalsPageComponent>): GoalsEditorComponent {
    return fixture.debugElement.query(By.directive(GoalsEditorComponent)).componentInstance as GoalsEditorComponent;
}

function weeklyScalingSwitch(fixture: ComponentFixture<GoalsPageComponent>): HTMLButtonElement {
    const host = fixture.nativeElement as HTMLElement;
    return requiredItem(host.querySelectorAll<HTMLButtonElement>('fd-goals-cycling-row footer button[role="switch"]'), 0);
}

type MacroState = {
    key: 'protein' | 'fats' | 'carbs' | 'fiber';
    labelKey: string;
    unit: string;
    max: number;
    value: number;
    percent: number;
    accent: string;
    gradient: string;
};

type GoalsFacadeMock = {
    calorieTarget: WritableSignal<number>;
    isLoadingGoals: WritableSignal<boolean>;
    hasLoadedGoals: WritableSignal<boolean>;
    isSavingGoals: WritableSignal<boolean>;
    hasLoadError: WritableSignal<boolean>;
    macroPresets: MacroPresetCatalog;
    waterValue: WritableSignal<number>;
    macroStates: WritableSignal<MacroState[]>;
    calorieCyclingEnabled: WritableSignal<boolean>;
    scaleMacrosWithCalories: WritableSignal<boolean>;
    hasSavedWeek: WritableSignal<boolean>;
    dayCalories: WritableSignal<Record<DayCalorieKey, number>>;
    bodyTargetValues: WritableSignal<{ weight: number; waist: number }>;
    currentBody: Signal<{ weight: number | null; waist: number | null }>;
    initialize: ReturnType<typeof vi.fn>;
    reload: ReturnType<typeof vi.fn>;
    saveAsync: ReturnType<typeof vi.fn<GoalsFacade['saveAsync']>>;
};

function createFacadeMock(): GoalsFacadeMock {
    const days = {
        mondayCalories: CALORIE_TARGET,
        tuesdayCalories: CALORIE_TARGET,
        wednesdayCalories: CALORIE_TARGET,
        thursdayCalories: CALORIE_TARGET,
        fridayCalories: CALORIE_TARGET,
        saturdayCalories: CALORIE_TARGET,
        sundayCalories: CALORIE_TARGET,
    };

    return {
        calorieTarget: signal(CALORIE_TARGET),
        isLoadingGoals: signal(false),
        hasLoadedGoals: signal(true),
        isSavingGoals: signal(false),
        hasLoadError: signal(false),
        macroPresets: MACRO_PRESETS,
        waterValue: signal(WATER_TARGET),
        macroStates: signal([createMacroState('protein'), createMacroState('fiber')]),
        calorieCyclingEnabled: signal(false),
        scaleMacrosWithCalories: signal(false),
        hasSavedWeek: signal(false),
        dayCalories: signal(days),
        bodyTargetValues: signal({ weight: BODY_WEIGHT, waist: 0 }),
        currentBody: signal({ weight: null, waist: null }),
        initialize: vi.fn(),
        reload: vi.fn(),
        saveAsync: vi.fn<GoalsFacade['saveAsync']>().mockResolvedValue(true),
    };
}

function createMacroState(key: MacroState['key']): MacroState {
    return {
        key,
        labelKey: `GOALS_PAGE.MACROS.${key.toUpperCase()}`,
        unit: 'g',
        max: 220,
        value: key === 'fiber' ? FIBER_TARGET : PROTEIN_TARGET,
        percent: 50,
        accent: 'var(--fd-color-green-500)',
        gradient: 'linear-gradient(90deg, green, red)',
    };
}

describe('Goals balance correction menu', () => {
    beforeEach(setupGoalsPageAsync);
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('previews both signs, disables impossible choices and undoes a correction', () => {
        TestBed.overrideProvider(ViewportService, { useValue: { isMobile: signal(false) } });
        const fixture = createComponent();
        const editor = getEditor(fixture);
        const host = fixture.nativeElement as HTMLElement;
        function trigger(): void {
            requiredItem(host.querySelectorAll<HTMLButtonElement>('.balance-action button'), 0).click();
            fixture.detectChanges();
        }
        trigger();
        const single = '.choices__single button';
        expect(document.querySelectorAll(single)).toHaveLength(1);
        expect(document.querySelector(single)?.textContent).toContain('+');
        requiredItem(document.querySelectorAll<HTMLButtonElement>(single), 0).click();
        fixture.detectChanges();
        expect(editor['draft']().macros.protein).toBe(CALORIE_TARGET / PROTEIN_CALORIES_PER_GRAM);
        expect(document.querySelector('.choices')).toBeNull();
        trigger();
        expect(editor['draft']().macros.protein).toBe(PROTEIN_TARGET);
        const belowProteinCalories = 400;
        editor['updateCalories'](belowProteinCalories);
        fixture.detectChanges();
        trigger();
        expect(document.querySelector(single)?.textContent).toContain('−');
        editor['updateCalories'](0);
        fixture.detectChanges();
        expect(document.querySelector<HTMLButtonElement>(single)?.disabled).toBe(true);
    });

    it('closes the mobile sheet after applying the calorie target from grams', async () => {
        TestBed.overrideProvider(ViewportService, { useValue: { isMobile: signal(true) } });
        const fixture = createComponent();
        const host = fixture.nativeElement as HTMLElement;
        requiredItem(host.querySelectorAll<HTMLButtonElement>('.balance-action button'), 0).click();
        fixture.detectChanges();
        await fixture.whenStable();
        requiredItem(document.querySelectorAll<HTMLButtonElement>('.choices--sheet .choices__main button'), 1).click();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(getEditor(fixture)['draft']().calories).toBe(PROTEIN_TARGET * PROTEIN_CALORIES_PER_GRAM);
        expect(document.querySelector('.choices--sheet')).toBeNull();
    });

    it('ignores stale actions after the plan or correction changes', () => {
        const editor = getEditor(createComponent());
        editor['recalculate']('day');
        editor['recalculate']('undo');
        editor['updateCalories'](0);
        editor['recalculate']('fit');
        expect(editor['draft']().macros.protein).toBe(PROTEIN_TARGET);
        expect(editor['undoNutrition']()).toBeNull();
    });
});

describe('Goals input boundaries', () => {
    beforeEach(setupGoalsPageAsync);
    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it('seeds an empty cycling week on the first valid base entry', () => {
        facade.calorieCyclingEnabled.set(true);
        facade.dayCalories.set(createDayCalories(0));
        facade.calorieTarget.set(0);
        const editor = getEditor(createComponent());
        editor['toggleBase']();
        editor['updateCalories'](0);
        editor['updateCalories'](-1);
        expect(editor['draft']().dayCalories).toEqual(createDayCalories(0));
        editor['updateCalories'](CALORIE_TARGET);
        expect(editor['draft']().dayCalories).toEqual(createDayCalories(CALORIE_TARGET));
        const changed = editor['draft']();
        editor['changeDays']('reset');
        expect(editor['draft']()).toBe(changed);
    });

    it('retains exact ratios through a zero starting target and a round trip', () => {
        facade.calorieTarget.set(0);
        const editor = getEditor(createComponent());
        editor['setPercentMode'](true);
        editor['updateCalories'](CALORIE_TARGET);
        expect(editor['draft']().macros.protein).toBe(PROTEIN_TARGET);
        editor['updateCalories'](EDITED_CALORIE_TARGET);
        editor['updateCalories'](CALORIE_TARGET);
        expect(editor['draft']().macros.protein).toBe(PROTEIN_TARGET);
    });

    it('handles focus leaving an empty calorie field without a matching edit start', () => {
        const fixture = createComponent();
        const host = fixture.nativeElement as HTMLElement;
        const field = requiredItem(host.querySelectorAll<HTMLInputElement>('#goals-editor-calories'), 0);
        field.value = '';
        field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
        const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
        field.dispatchEvent(escape);
        expect(escape.defaultPrevented).toBe(false);
        expect(getEditor(fixture)['draft']().calories).toBe(CALORIE_TARGET);
    });

    it('restores a remembered preset when the saved energy targets still match', () => {
        vi.spyOn(GoalPresetPreference.prototype, 'read').mockReturnValue('classic');
        // Classic is 30% protein, 40% carbs and 30% fat at 2100 kcal.
        const grams = { protein: 157.5, carbs: 210, fats: 70 };
        facade.macroStates.set(
            (['protein', 'carbs', 'fats'] as const).map(key => ({
                ...createMacroState(key),
                value: grams[key],
            })),
        );
        expect(getEditor(createComponent())['draft']().preset).toBe('classic');
    });
});

describe('Goals save actions', () => {
    beforeEach(setupGoalsPageAsync);
    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    it('ignores retry after leaving a failed editor', async () => {
        facade.saveAsync.mockResolvedValueOnce(false);
        const fixture = createComponent();
        getEditor(fixture)['updateWater'](RETRY_WATER_TARGET);
        await TestBed.inject(UnsavedChangesService).getHandler()?.save();
        const retry = facade.saveAsync.mock.calls[0]?.[1];
        fixture.destroy();
        if (typeof retry !== 'function') {
            throw new Error('Expected retry action');
        }
        retry();
        expect(facade.saveAsync).toHaveBeenCalledOnce();
    });

    it('keeps a newer day edit when an earlier week undo is clicked', async () => {
        facade.calorieCyclingEnabled.set(true);
        facade.dayCalories.set({ ...createDayCalories(CALORIE_TARGET), saturdayCalories: EDITED_CALORIE_TARGET });
        const editor = getEditor(createComponent());
        const success = vi.spyOn(TestBed.inject(FdUiToastService), 'success');
        vi.useFakeTimers();
        editor['selectedKey'].set('saturdayCalories');
        editor['changeDays']('copy');
        await TestBed.inject(UnsavedChangesService).getHandler()?.save();
        const feedbackDelay = 1000;
        await vi.advanceTimersByTimeAsync(feedbackDelay);
        const undo = requiredItem(success.mock.results, 0);
        if (undo.type !== 'return') {
            throw new Error('Expected undo action');
        }
        editor['updateDayCalories']({ key: 'sundayCalories', value: CALORIE_TARGET });
        // The toast can emit an already-dispatched click while it is being dismissed.
        undo.value.notifyAction();
        expect(editor['draft']().dayCalories.sundayCalories).toBe(CALORIE_TARGET);
    });
});
