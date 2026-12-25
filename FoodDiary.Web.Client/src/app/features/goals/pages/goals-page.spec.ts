import { computed, type Signal, signal, type WritableSignal } from '@angular/core';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { UnsavedChangesService } from '../../../services/unsaved-changes.service';
import type { DayCalorieKey } from '../../../shared/models/goals.data';
import { CurrentLocalDayService } from '../../../shared/platform/current-local-day.service';
import { GoalsFacade, MACRO_PRESETS, type MacroPresetCatalog } from '../lib/goals.facade';
import { createDayCalories } from '../lib/goals-state.mapper';
import { GoalsEditorComponent } from './goals-editor/goals-editor';
import { GoalsPageComponent } from './goals-page';

const CALORIE_TARGET = 2100;
const WATER_TARGET = 2200;
const BODY_WEIGHT = 72;
const FIBER_TARGET = 30;
const PROTEIN_TARGET = 150;
const RETRY_WATER_TARGET = 2500;
const NEWER_WATER_TARGET = 3000;
const EDITED_CALORIE_TARGET = 2500;

let facade: GoalsFacadeMock;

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
        facade.hasLoadError.set(true);
        const fixture = createComponent();

        fixture.debugElement.query(By.css('fd-error-state')).triggerEventHandler('retry');

        expect(facade.reload).toHaveBeenCalledTimes(1);
    });

    it('delegates editor save to the facade', () => {
        const fixture = createComponent();
        const request = { dailyCalorieTarget: CALORIE_TARGET };

        void getEditor(fixture).saveRequest()(request);

        expect(facade.saveManuallyAsync).toHaveBeenCalledWith(request);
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
        expect(facade.saveManuallyAsync).not.toHaveBeenCalled();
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

describe('GoalsPageComponent calorie cycling', () => {
    beforeEach(setupGoalsPageAsync);

    it.each([CALORIE_TARGET, 0])(
        'initializes an empty cycling week from the %s calorie goal without saving automatically',
        async calories => {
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
            expect(facade.saveManuallyAsync).not.toHaveBeenCalled();
            expect(await handler?.save()).toBe(true);
            expect(facade.saveManuallyAsync).toHaveBeenCalledWith(
                expect.objectContaining({ calorieCyclingEnabled: true, ...createDayCalories(calories) }),
            );
        },
    );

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
        expect(facade.saveManuallyAsync).not.toHaveBeenCalled();
    });

    it('preserves a previously configured cycling week, including zero calorie days, when cycling is enabled again', async () => {
        const days = { ...createDayCalories(0), mondayCalories: CALORIE_TARGET, sundayCalories: EDITED_CALORIE_TARGET };
        facade.dayCalories.set(days);
        const fixture = createComponent();
        const editor = getEditor(fixture);
        editor['updateCycling'](true);
        editor['updateCycling'](false);
        editor['updateCycling'](true);

        expect(await TestBed.inject(UnsavedChangesService).getHandler()?.save()).toBe(true);
        expect(facade.saveManuallyAsync).toHaveBeenCalledWith(expect.objectContaining({ calorieCyclingEnabled: true, ...days }));
    });
});

describe('GoalsPageComponent saving drafts', () => {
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
        expect(facade.saveManuallyAsync).not.toHaveBeenCalled();
    });

    it('ignores automatic day values when cycling is turned back off', () => {
        facade.dayCalories.set(createDayCalories(0));
        const editor = getEditor(createComponent());
        editor['updateCycling'](true);
        editor['updateCycling'](false);
        expect(TestBed.inject(UnsavedChangesService).getHandler()?.hasChanges()).toBe(false);
    });

    it('preserves unsaved goals after failure and permits a successful retry', async () => {
        facade.saveManuallyAsync.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
        const fixture = createComponent();
        getEditor(fixture)['updateWater'](RETRY_WATER_TARGET);
        fixture.detectChanges();
        const handler = TestBed.inject(UnsavedChangesService).getHandler();

        expect(await handler?.save()).toBe(false);
        fixture.detectChanges();
        expect(handler?.hasChanges()).toBe(true);
        const element = fixture.nativeElement as HTMLElement;
        expect(element.querySelector('fd-unsaved-changes-bar')).not.toBeNull();

        expect(await handler?.save()).toBe(true);
        fixture.detectChanges();
        expect(handler?.hasChanges()).toBe(false);
        expect(facade.saveManuallyAsync).toHaveBeenCalledTimes(2);
        expect(facade.saveManuallyAsync).toHaveBeenLastCalledWith(expect.objectContaining({ waterGoal: RETRY_WATER_TARGET }));
    });

    it('waits for saving and retains edits made while the request is pending', async () => {
        let completeSave: (saved: boolean) => void = () => {};
        facade.saveManuallyAsync.mockReturnValue(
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
        expect(facade.saveManuallyAsync).toHaveBeenCalledTimes(1);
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
        expect(facade.saveManuallyAsync).not.toHaveBeenCalled();
        expect(handler?.hasChanges()).toBe(true);
        expect(input.getAttribute('aria-invalid')).toBe('true');
        expect(input.getAttribute('aria-describedby')).toBe(`goals-editor-${field}-error`);
        expect(element.querySelector(`#goals-editor-${field}-error`)).not.toBeNull();
        const buttons = element.querySelectorAll<HTMLButtonElement>('fd-unsaved-changes-bar button');
        expect(requiredItem(buttons, 1).disabled).toBe(true);

        input.value = '0';
        input.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        expect(input.getAttribute('aria-invalid')).toBe('false');
        expect(element.querySelector(`#goals-editor-${field}-error`)).toBeNull();
        expect(await handler?.save()).toBe(true);
        expect(facade.saveManuallyAsync).toHaveBeenCalledTimes(1);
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
        facade.saveManuallyAsync.mockReturnValueOnce(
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
    isSavingGoals: WritableSignal<boolean>;
    hasLoadError: WritableSignal<boolean>;
    saveStatusKey: Signal<string | null>;
    macroPresets: MacroPresetCatalog;
    waterValue: WritableSignal<number>;
    macroStates: WritableSignal<MacroState[]>;
    calorieCyclingEnabled: WritableSignal<boolean>;
    dayCalories: WritableSignal<Record<DayCalorieKey, number>>;
    bodyTargetValues: WritableSignal<{ weight: number; waist: number }>;
    currentBody: Signal<{ weight: number | null; waist: number | null }>;
    initialize: ReturnType<typeof vi.fn>;
    reload: ReturnType<typeof vi.fn>;
    saveManuallyAsync: ReturnType<typeof vi.fn>;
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
        isSavingGoals: signal(false),
        hasLoadError: signal(false),
        saveStatusKey: computed(() => null),
        macroPresets: MACRO_PRESETS,
        waterValue: signal(WATER_TARGET),
        macroStates: signal([createMacroState('protein'), createMacroState('fiber')]),
        calorieCyclingEnabled: signal(false),
        dayCalories: signal(days),
        bodyTargetValues: signal({ weight: BODY_WEIGHT, waist: 0 }),
        currentBody: signal({ weight: null, waist: null }),
        initialize: vi.fn(),
        reload: vi.fn(),
        saveManuallyAsync: vi.fn().mockResolvedValue(true),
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
