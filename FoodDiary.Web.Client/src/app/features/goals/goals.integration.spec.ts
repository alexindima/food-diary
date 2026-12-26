import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastRef, FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, type Mock, onTestFinished, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../testing/async-testing';
import { stubScrollIntoView } from '../../../testing/dom-testing';
import { requiredItem } from '../../../testing/required-item';
import { provideTranslateTesting } from '../../../testing/translate-testing.module';
import { ProfileMeasurementsService } from '../../shared/api/profile-measurements.service';
import { MeasurementSystemService } from '../../shared/measurements/measurement-system.service';
import { type DayCalorieKey, DAYS_OF_WEEK, type GoalsResponse } from '../../shared/models/goals.data';
import { BrowserStorageService } from '../../shared/platform/browser-storage.service';
import { NutritionDataInvalidationService } from '../../shared/state/nutrition-data-invalidation.service';
import { GoalsService } from './api/goals.service';
import goalsRoutes from './goals.routes';

@Component({ template: '<h1>Other page</h1>', changeDetection: ChangeDetectionStrategy.OnPush })
class OtherPageComponent {}

const GOALS: GoalsResponse = {
    revision: '1',
    dailyCalorieTarget: 2000,
    proteinTarget: 110,
    fatTarget: 65,
    carbTarget: 210,
    fiberTarget: 25,
    waterGoal: 2000,
    desiredWeightKg: 72,
    desiredWaistCm: 82,
    calorieCyclingEnabled: false,
};
const UPDATED_CALORIES = 2400;
const CLASSIC_PROTEIN_GRAMS = 180;
const CLASSIC_FAT_GRAMS = 80;
const CLASSIC_CARB_GRAMS = 240;
const EDITED_PROTEIN_GRAMS = 175;
const IMPERIAL_WEIGHT = 154.32;
const IMPERIAL_WAIST = 31.5;
const CANONICAL_WEIGHT = 70;
const CANONICAL_WAIST = 80.01;
const IMPERIAL_LIMIT_EXCESS = 0.02;
const BODY_TARGET_INCREMENT = 0.01;

type GoalsApi = {
    [Method in 'getGoalsStrict' | 'updateGoalsStrict']: Mock<GoalsService[Method]>;
};

type GoalsRouteSetup = {
    api: GoalsApi;
    showSuccess: Mock<FdUiToastService['success']>;
    undo: FdUiToastRef;
    reportChange: Mock<NutritionDataInvalidationService['reportGoalMutation']>;
    startTour: Mock<FdTourService['start']>;
};

function configureGoals(): GoalsRouteSetup {
    const api: GoalsApi = {
        getGoalsStrict: vi.fn<GoalsService['getGoalsStrict']>().mockReturnValue(of(GOALS)),
        updateGoalsStrict: vi.fn<GoalsService['updateGoalsStrict']>().mockReturnValue(of(GOALS)),
    };
    const undo = new FdUiToastRef(vi.fn());
    const showSuccess = vi.fn<FdUiToastService['success']>().mockReturnValue(undo);
    const reportChange = vi.fn<NutritionDataInvalidationService['reportGoalMutation']>();
    const startTour = vi.fn<FdTourService['start']>();
    TestBed.configureTestingModule({
        providers: [
            provideRouter([
                { path: 'goals', children: goalsRoutes },
                { path: 'other', component: OtherPageComponent },
            ]),
            provideTranslateTesting(),
            { provide: GoalsService, useValue: api },
            {
                provide: ProfileMeasurementsService,
                useValue: {
                    getLatestWeight: vi.fn<ProfileMeasurementsService['getLatestWeight']>().mockReturnValue(of(null)),
                    getLatestWaist: vi.fn<ProfileMeasurementsService['getLatestWaist']>().mockReturnValue(of(null)),
                },
            },
            { provide: BrowserStorageService, useValue: { getItem: (): null => null, setItem: vi.fn() } },
            { provide: FdUiToastService, useValue: { success: showSuccess, error: vi.fn() } },
            { provide: NutritionDataInvalidationService, useValue: { reportGoalMutation: reportChange } },
            { provide: FdTourService, useValue: { start: startTour } },
        ],
    });
    return { api, showSuccess, undo, reportChange, startTour };
}

function page(harness: RouterTestingHarness): HTMLElement {
    const host = harness.routeNativeElement;
    if (host === null) {
        throw new Error('Expected a rendered goals route');
    }
    return host;
}

function requiredInput(host: HTMLElement, selector: string): HTMLInputElement {
    const input = host.querySelector(selector);
    if (!(input instanceof HTMLInputElement)) {
        throw new Error(`Expected a goals input matching ${selector}`);
    }
    return input;
}

function requiredButton(host: ParentNode, selector: string): HTMLButtonElement {
    const button = host.querySelector(selector);
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error(`Expected a goals button matching ${selector}`);
    }
    return button;
}

function editNumber(input: HTMLInputElement, value: number): void {
    input.focus();
    input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
}

function enterIncompleteNumber(input: HTMLInputElement): void {
    input.focus();
    // jsdom cannot type a lone minus into number fields. Chrome proves the native keystroke.
    const badInput = vi.spyOn(input.validity, 'badInput', 'get').mockReturnValue(true);
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.blur();
    badInput.mockRestore();
}

function redraw(harness: RouterTestingHarness): void {
    TestBed.tick();
    harness.detectChanges();
}

async function confirmGoalsDepartureAsync(harness: RouterTestingHarness, selector: string): Promise<void> {
    const action = await vi.waitFor(() => {
        redraw(harness);
        return requiredButton(document, `fd-unsaved-changes-dialog ${selector}`);
    });
    action.click();
}

describe('Routed goal refresh deduplication', () => {
    it('opens only one retry while the selected request is pending, then permits a later retry', async () => {
        const { api } = configureGoals();
        const pending = new Subject<GoalsResponse>();
        const current = { ...GOALS, dailyCalorieTarget: UPDATED_CALORIES };
        api.getGoalsStrict
            .mockReturnValueOnce(throwError(() => new Error('Initial read unavailable')))
            .mockReturnValueOnce(pending)
            .mockReturnValueOnce(of(current));
        const harness = await RouterTestingHarness.create('/goals');
        const host = page(harness);
        const retry = requiredButton(host, 'fd-error-state button');
        retry.click();
        retry.click();
        redraw(harness);

        expect(api.getGoalsStrict).toHaveBeenCalledTimes(2);
        expect(pending.observed).toBe(true);
        expect(host.querySelector('fd-page-skeleton fd-goals-skeleton')).toBeInstanceOf(HTMLElement);
        pending.error(new Error('Retry unavailable'));
        await waitForAsyncTasksAsync();
        redraw(harness);
        expect(host.querySelector('fd-error-state')).not.toBeNull();
        requiredButton(host, 'fd-error-state button').click();
        redraw(harness);

        const expectedReadCountAfterRecovery = 3;
        expect(api.getGoalsStrict).toHaveBeenCalledTimes(expectedReadCountAfterRecovery);
        expect(requiredInput(host, '#goals-editor-calories').value).toBe(String(UPDATED_CALORIES));
        expect(host.querySelector('fd-page-skeleton')).toBeNull();
    });
});

describe('Routed goal save before departure', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'matchMedia',
            vi.fn(() => ({ matches: false })),
        );
        onTestFinished(() => {
            vi.unstubAllGlobals();
        });
    });

    it('saves a newer edit with the confirmed revision before leaving without a dialog', async () => {
        const { api, reportChange } = configureGoals();
        const dialogs = TestBed.inject(FdUiDialogService);
        onTestFinished(() => {
            dialogs.closeAll();
        });
        const pending = new Subject<GoalsResponse | null>();
        const submittedWaterGoal = 2300;
        const newerWaterGoal = 2600;
        api.updateGoalsStrict.mockReturnValueOnce(pending).mockReturnValueOnce(of({ ...GOALS, waterGoal: newerWaterGoal }));
        const harness = await RouterTestingHarness.create('/goals');
        const router = TestBed.inject(Router);
        const host = page(harness);
        const water = requiredInput(host, '#goals-editor-water');
        editNumber(water, submittedWaterGoal);
        water.blur();
        redraw(harness);
        expect(pending.observed).toBe(true);
        editNumber(water, newerWaterGoal);
        redraw(harness);
        water.blur();
        const departure = router.navigateByUrl('/other');
        expect(api.updateGoalsStrict).toHaveBeenCalledExactlyOnceWith({ waterGoal: submittedWaterGoal, expectedRevision: '1' });
        expect(water.value).toBe(String(newerWaterGoal));
        expect(host.querySelector('fd-unsaved-changes-bar')).toBeNull();
        pending.next({ ...GOALS, waterGoal: submittedWaterGoal, revision: '2' });
        pending.complete();
        await expect(departure).resolves.toBe(true);
        expect(document.querySelector('fd-unsaved-changes-dialog')).toBeNull();
        expect(api.updateGoalsStrict).toHaveBeenCalledTimes(2);
        expect(api.updateGoalsStrict).toHaveBeenLastCalledWith({ waterGoal: newerWaterGoal, expectedRevision: '2' });
        expect(reportChange).toHaveBeenCalledTimes(2);
        expect(page(harness).textContent).toContain('Other page');
    });

    it('keeps invalid input for correction and permits deliberate discard without writing it', async () => {
        const { api } = configureGoals();
        const dialogs = TestBed.inject(FdUiDialogService);
        onTestFinished(() => {
            dialogs.closeAll();
        });
        const harness = await RouterTestingHarness.create('/goals');
        const router = TestBed.inject(Router);
        const water = requiredInput(page(harness), '#goals-editor-water');
        editNumber(water, -1);
        redraw(harness);
        const invalidSave = router.navigateByUrl('/other');
        await confirmGoalsDepartureAsync(harness, '.unsaved-changes-dialog__action--primary button');
        await expect(invalidSave).resolves.toBe(false);
        redraw(harness);

        expect(router.url).toBe('/goals');
        expect(water.value).toBe('-1');
        expect(water.getAttribute('aria-invalid')).toBe('true');
        expect(api.updateGoalsStrict).not.toHaveBeenCalled();
        const discard = router.navigateByUrl('/other');
        await confirmGoalsDepartureAsync(harness, 'fd-ui-button:nth-child(2) button');
        await expect(discard).resolves.toBe(true);
        expect(page(harness).textContent).toContain('Other page');
        expect(api.updateGoalsStrict).not.toHaveBeenCalled();
    });
});

describe('Routed body goal validation before departure', () => {
    it('blocks Save and Leave for a negative waist that would round to zero, then saves a corrected target', async () => {
        const { api } = configureGoals();
        const dialogs = TestBed.inject(FdUiDialogService);
        vi.stubGlobal(
            'matchMedia',
            vi.fn(() => ({ matches: false })),
        );
        onTestFinished(() => {
            dialogs.closeAll();
            vi.unstubAllGlobals();
        });
        TestBed.inject(MeasurementSystemService).setSystem('imperial');
        const harness = await RouterTestingHarness.create('/goals');
        const router = TestBed.inject(Router);
        const waist = requiredInput(page(harness), '#goals-editor-waist');
        const belowMinimum = -0.001;
        editNumber(waist, belowMinimum);
        redraw(harness);
        expect(waist.validity.rangeUnderflow).toBe(true);

        const invalidDeparture = router.navigateByUrl('/other');
        await confirmGoalsDepartureAsync(harness, '.unsaved-changes-dialog__action--primary button');
        await expect(invalidDeparture).resolves.toBe(false);
        redraw(harness);
        expect(router.url).toBe('/goals');
        expect(waist.value).toBe(String(belowMinimum));
        expect(waist.getAttribute('aria-describedby')).toBe('goals-editor-waist-error');
        expect(api.updateGoalsStrict).not.toHaveBeenCalled();

        api.updateGoalsStrict.mockReturnValueOnce(of({ ...GOALS, desiredWaistCm: CANONICAL_WAIST }));
        editNumber(waist, IMPERIAL_WAIST);
        waist.blur();
        redraw(harness);
        expect(waist.getAttribute('aria-describedby')).toBeNull();
        const correctedDeparture = router.navigateByUrl('/other');
        await expect(correctedDeparture).resolves.toBe(true);
        expect(page(harness).textContent).toContain('Other page');
        expect(api.updateGoalsStrict).toHaveBeenCalledExactlyOnceWith({ desiredWaistCm: CANONICAL_WAIST, expectedRevision: '1' });
    });
});

describe('Routed nutrition goal number edits', () => {
    it.each([
        { field: 'calories', target: 'dailyCalorieTarget', correction: 1950.5 },
        { field: 'protein', target: 'proteinTarget', correction: 123.5 },
        { field: 'water', target: 'waterGoal', correction: 2210.5 },
    ] as const)('blocks saving an unfinished $field value until it is corrected', async ({ field, target, correction }) => {
        const { api } = configureGoals();
        api.updateGoalsStrict.mockReturnValueOnce(of({ ...GOALS, [target]: correction }));
        const harness = await RouterTestingHarness.create('/goals');
        const host = page(harness);
        const input = requiredInput(host, `#goals-editor-${field}`);
        expect(input.value).toBe(String(GOALS[target]));

        enterIncompleteNumber(input);
        redraw(harness);

        expect(input.value).toBe('');
        expect(input.getAttribute('aria-invalid')).toBe('true');
        expect(api.updateGoalsStrict).not.toHaveBeenCalled();

        editNumber(input, correction);
        redraw(harness);
        expect(input.getAttribute('aria-invalid')).toBe('false');
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await harness.fixture.whenStable();
        redraw(harness);

        expect(api.updateGoalsStrict).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ [target]: correction }));
        expect(host.querySelector('fd-page-header [role="status"]')).toBeNull();
        expect(host.querySelector('fd-unsaved-changes-bar')).toBeNull();
    });
});

describe('Routed goals load', () => {
    it('renders loading, lets the user retry an unsuccessful read and restores the editor', async () => {
        const { api } = configureGoals();
        const pending = new Subject<GoalsResponse>();
        api.getGoalsStrict.mockReturnValueOnce(pending);
        const harness = await RouterTestingHarness.create('/goals');
        const host = page(harness);
        expect(host.querySelector('fd-page-header [role="status"]')).toBeNull();
        expect(host.querySelector('fd-page-skeleton fd-goals-skeleton')).toBeInstanceOf(HTMLElement);
        expect(host.querySelector('fd-goals-editor')).toBeNull();

        pending.error(new Error('Goal history unavailable'));
        await waitForAsyncTasksAsync();
        redraw(harness);
        expect(host.querySelector('fd-error-state [role="alert"]')?.textContent).toContain('ERRORS.LOAD_FAILED_TITLE');
        expect(host.querySelector('fd-goals-editor')).toBeNull();
        requiredButton(host, 'fd-error-state button').click();
        redraw(harness);

        expect(api.getGoalsStrict).toHaveBeenCalledTimes(2);
        expect(requiredInput(host, '#goals-editor-calories').value).toBe(String(GOALS.dailyCalorieTarget));
        expect(host.querySelector('fd-error-state')).toBeNull();
        expect(api.updateGoalsStrict).not.toHaveBeenCalled();
    });

    it('releases a pending goals read when the routed editor is left', async () => {
        const { api } = configureGoals();
        const pending = new Subject<GoalsResponse>();
        api.getGoalsStrict.mockReturnValueOnce(pending);
        const harness = await RouterTestingHarness.create('/goals');
        expect(pending.observed).toBe(true);

        await harness.navigateByUrl('/other');

        expect(pending.observed).toBe(false);
        pending.next(GOALS);
        pending.complete();
        expect(page(harness).textContent).toContain('Other page');
        expect(api.updateGoalsStrict).not.toHaveBeenCalled();
    });
});

describe('Routed macro units', () => {
    it('switches units without a mutation and preserves the original shares through an empty calorie field', async () => {
        const { api } = configureGoals();
        const harness = await RouterTestingHarness.create('/goals');
        const host = page(harness);
        const calories = requiredInput(host, '#goals-editor-calories');
        const protein = requiredInput(host, '#goals-editor-protein');
        requiredButton(host, 'fd-ui-segmented-toggle button[value="percent"]').click();
        redraw(harness);
        expect(protein.value).toBe('22');
        expect(host.querySelector('fd-unsaved-changes-bar')).toBeNull();

        calories.focus();
        calories.value = '';
        calories.dispatchEvent(new Event('input', { bubbles: true }));
        redraw(harness);
        expect(protein.disabled).toBe(true);
        expect(requiredButton(host, 'fd-goals-macro-control[data-key="protein"] fd-ui-button:last-child button').disabled).toBe(true);
        expect(requiredInput(host, '#goals-editor-fiber').disabled).toBe(false);

        editNumber(calories, UPDATED_CALORIES);
        redraw(harness);
        expect(protein.disabled).toBe(false);
        expect(protein.value).toBe('22');
        requiredButton(host, 'fd-ui-segmented-toggle button[value="grams"]').click();
        redraw(harness);
        expect(protein.value).toBe('132');
        expect(requiredInput(host, '#goals-editor-fats').value).toBe('78');
        expect(requiredInput(host, '#goals-editor-carbs').value).toBe('252');
        expect(requiredInput(host, '#goals-editor-fiber').value).toBe(String(GOALS.fiberTarget));
        expect(api.updateGoalsStrict).not.toHaveBeenCalled();
        calories.blur();
        await harness.fixture.whenStable();
        expect(api.updateGoalsStrict).toHaveBeenCalledExactlyOnceWith({
            dailyCalorieTarget: UPDATED_CALORIES,
            proteinTarget: 132,
            fatTarget: 78,
            carbTarget: 252,
            expectedRevision: '1',
        });
    });

    it('steps by one percentage point, edits fiber in grams and saves only the changed gram targets', async () => {
        const { api } = configureGoals();
        const saved = { proteinTarget: 150, fiberTarget: 26 };
        api.updateGoalsStrict.mockReturnValueOnce(of({ ...GOALS, ...saved }));
        const harness = await RouterTestingHarness.create('/goals');
        const host = page(harness);
        const protein = requiredInput(host, '#goals-editor-protein');
        requiredButton(host, 'fd-ui-segmented-toggle button[value="percent"]').click();
        redraw(harness);

        const proteinPercent = 30;
        editNumber(protein, proteinPercent);
        redraw(harness);
        requiredButton(host, 'fd-goals-macro-control[data-key="protein"] fd-ui-button:last-child button').click();
        redraw(harness);
        expect(protein.valueAsNumber).toBe(proteinPercent + 1);
        requiredButton(host, 'fd-goals-macro-control[data-key="protein"] fd-ui-button:first-child button').click();
        requiredButton(host, 'fd-goals-macro-control[data-key="fiber"] fd-ui-button:last-child button').click();
        redraw(harness);
        expect(protein.valueAsNumber).toBe(proteinPercent);
        expect(requiredInput(host, '#goals-editor-fiber').valueAsNumber).toBe(saved.fiberTarget);

        expect(api.updateGoalsStrict).not.toHaveBeenCalled();
        protein.blur();
        await harness.fixture.whenStable();
        redraw(harness);
        expect(api.updateGoalsStrict).toHaveBeenCalledExactlyOnceWith({ ...saved, expectedRevision: '1' });
        expect(host.querySelector('fd-unsaved-changes-bar')).toBeNull();
    });
});

describe('Routed goal preset catalog', () => {
    it('lists every macro preset and preserves the selected amounts when switching back to custom', async () => {
        stubScrollIntoView();
        const { api } = configureGoals();
        const options = [
            { label: 'CUSTOM', grams: ['110', '65', '210'] },
            { label: 'BALANCED_GYM', grams: ['200', '88.89', '100'] },
            { label: 'CLASSIC', grams: ['150', '66.67', '200'] },
            { label: 'LOW_CARB', grams: ['250', '66.67', '100'] },
            { label: 'HIGH_CARB', grams: ['125', '55.56', '250'] },
            { label: 'ENDURANCE', grams: ['100', '66.67', '250'] },
        ];
        const harness = await RouterTestingHarness.create('/goals');
        const host = page(harness);
        const control = requiredButton(host, '.goals-editor-nutrition__preset button[aria-haspopup="listbox"]');
        const labels = options.map(option => `GOALS_PAGE.MACRO_PRESET_${option.label}`);
        const macroInputs = ['protein', 'fats', 'carbs'].map(macro => requiredInput(host, `#goals-editor-${macro}`));
        const readMacros = (): string[] => macroInputs.map(input => input.value);
        const select = (index: number): void => {
            control.click();
            redraw(harness);
            const menu = [...document.querySelectorAll<HTMLButtonElement>('[role="listbox"] [role="option"]')];
            expect(menu.map(option => option.textContent.trim())).toEqual(labels);
            requiredItem(menu, index).click();
            redraw(harness);
            expect(control.title).toBe(labels[index]);
        };

        for (const [index, option] of options.entries()) {
            select(index);
            expect(readMacros()).toEqual(option.grams);
            expect(requiredInput(host, '#goals-editor-fiber').value).toBe(String(GOALS.fiberTarget));
        }

        const enduranceMacros = readMacros();
        expect(control.textContent).toContain('20 / 30 / 50');
        select(0);
        expect(control.textContent).toContain(labels[0]);
        await vi.waitFor(() => {
            expect(api.updateGoalsStrict).toHaveBeenCalledOnce();
        });
        editNumber(requiredInput(host, '#goals-editor-calories'), UPDATED_CALORIES);
        redraw(harness);
        expect(readMacros()).toEqual(enduranceMacros);
        expect(api.updateGoalsStrict).toHaveBeenCalledOnce();
    });
});

describe('Routed goal preset', () => {
    it('recalculates a selected preset for changed calories, then saves a manually customized macro', async () => {
        stubScrollIntoView();
        const { api, reportChange } = configureGoals();
        const chosen = { ...GOALS, proteinTarget: 150, fatTarget: 66.67, carbTarget: 200, revision: '2' };
        const recalculated = {
            ...GOALS,
            dailyCalorieTarget: UPDATED_CALORIES,
            proteinTarget: CLASSIC_PROTEIN_GRAMS,
            fatTarget: CLASSIC_FAT_GRAMS,
            carbTarget: CLASSIC_CARB_GRAMS,
            revision: '3',
        };
        api.updateGoalsStrict
            .mockReturnValueOnce(of(chosen))
            .mockReturnValueOnce(of(recalculated))
            .mockReturnValueOnce(of({ ...recalculated, proteinTarget: EDITED_PROTEIN_GRAMS, revision: '4' }));
        const harness = await RouterTestingHarness.create('/goals');
        const host = page(harness);
        const presetControl = requiredButton(host, '.goals-editor-nutrition__preset button[aria-haspopup="listbox"]');
        presetControl.click();
        redraw(harness);
        const preset = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="listbox"] [role="option"]')).find(
            option => option.textContent.trim() === 'GOALS_PAGE.MACRO_PRESET_CLASSIC',
        );
        if (preset === undefined) {
            throw new Error('Classic macro preset is missing');
        }
        preset.click();
        await vi.waitFor(() => {
            expect(api.updateGoalsStrict).toHaveBeenCalledOnce();
        });
        redraw(harness);

        const calories = requiredInput(host, '#goals-editor-calories');
        editNumber(calories, UPDATED_CALORIES);
        redraw(harness);
        const protein = requiredInput(host, '#goals-editor-protein');
        expect(protein.value).toBe(String(CLASSIC_PROTEIN_GRAMS));
        expect(requiredInput(host, '#goals-editor-fats').value).toBe(String(CLASSIC_FAT_GRAMS));
        expect(requiredInput(host, '#goals-editor-carbs').value).toBe(String(CLASSIC_CARB_GRAMS));
        expect(requiredInput(host, '#goals-editor-fiber').value).toBe(String(GOALS.fiberTarget));
        expect(api.updateGoalsStrict).toHaveBeenCalledOnce();
        calories.blur();
        await harness.fixture.whenStable();
        expect(api.updateGoalsStrict).toHaveBeenLastCalledWith({
            dailyCalorieTarget: UPDATED_CALORIES,
            proteinTarget: CLASSIC_PROTEIN_GRAMS,
            fatTarget: CLASSIC_FAT_GRAMS,
            carbTarget: CLASSIC_CARB_GRAMS,
            expectedRevision: '2',
        });

        vi.useFakeTimers();
        try {
            editNumber(protein, EDITED_PROTEIN_GRAMS);
            redraw(harness);
            const draftObservationMs = 1000;
            await vi.advanceTimersByTimeAsync(draftObservationMs);
            expect(api.updateGoalsStrict).toHaveBeenCalledTimes(2);
        } finally {
            vi.useRealTimers();
        }
        expect(presetControl.textContent).toContain('GOALS_PAGE.MACRO_PRESET_CUSTOM');
        protein.blur();
        await harness.fixture.whenStable();
        redraw(harness);

        const savedEdits = 3;
        expect(api.updateGoalsStrict).toHaveBeenCalledTimes(savedEdits);
        expect(api.updateGoalsStrict).toHaveBeenLastCalledWith({ proteinTarget: EDITED_PROTEIN_GRAMS, expectedRevision: '3' });
        expect(reportChange).toHaveBeenCalledTimes(savedEdits);
        expect(host.querySelector('fd-unsaved-changes-bar')).toBeNull();
        expect(protein.value).toBe(String(EDITED_PROTEIN_GRAMS));
    });
});

describe('Routed goal preset translations and tour', () => {
    it('updates an already mounted preset label on a language change and starts help only from its button', async () => {
        const { api, startTour } = configureGoals();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { GOALS_PAGE: { MACRO_PRESET_CUSTOM: 'Custom' } });
        translate.setTranslation('ru', { GOALS_PAGE: { MACRO_PRESET_CUSTOM: 'Свой набор' } });
        await firstValueFrom(translate.use('en'));
        const harness = await RouterTestingHarness.create('/goals');
        const host = page(harness);
        const select = requiredButton(host, '.goals-editor-nutrition__preset button[aria-haspopup="listbox"]');
        expect(select.textContent).toContain('Custom');
        expect(startTour).not.toHaveBeenCalled();

        await firstValueFrom(translate.use('ru'));
        redraw(harness);

        expect(select.textContent).toContain('Свой набор');
        expect(api.getGoalsStrict).toHaveBeenCalledOnce();
        requiredButton(host, '[data-tour-id="goals-tour-help"] button').click();
        expect(startTour).toHaveBeenCalledExactlyOnceWith(expect.any(Object), { force: true });
    });
});

describe('Routed body goal limits', () => {
    it.each([
        { system: 'metric', field: 'weight', maximum: 500, key: 'desiredWeightKg', canonical: 500 },
        { system: 'metric', field: 'waist', maximum: 300, key: 'desiredWaistCm', canonical: 300 },
        { system: 'imperial', field: 'weight', maximum: 1102.31, key: 'desiredWeightKg', canonical: 500 },
        { system: 'imperial', field: 'waist', maximum: 118.11, key: 'desiredWaistCm', canonical: 300 },
    ] as const)(
        'enforces the native $system $field limit and saves the exact canonical maximum',
        async ({ system, field, maximum, key, canonical }) => {
            const { api } = configureGoals();
            TestBed.inject(MeasurementSystemService).setSystem(system);
            const harness = await RouterTestingHarness.create('/goals');
            const host = page(harness);
            const input = requiredInput(host, `#goals-editor-${field}`);
            expect(Number(input.max)).toBe(maximum);

            const aboveMaximum = maximum + BODY_TARGET_INCREMENT;
            editNumber(input, aboveMaximum);
            redraw(harness);
            expect(input.validity.rangeOverflow).toBe(true);
            input.blur();
            await harness.fixture.whenStable();

            expect(api.updateGoalsStrict).not.toHaveBeenCalled();
            expect(input.getAttribute('aria-invalid')).toBe('true');
            expect(input.valueAsNumber).toBe(aboveMaximum);

            api.updateGoalsStrict.mockReturnValueOnce(of({ ...GOALS, [key]: canonical }));
            editNumber(input, maximum);
            redraw(harness);
            expect(input.validity.valid).toBe(true);
            input.blur();
            await harness.fixture.whenStable();
            redraw(harness);

            expect(api.updateGoalsStrict).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ [key]: canonical }));
            expect(input.valueAsNumber).toBe(maximum);
            expect(input.getAttribute('aria-invalid')).toBe('false');
        },
    );
});

describe('Routed out-of-range body goal editing', () => {
    it('restores the loaded value on Escape after an invalid edit that left the canonical target untouched', async () => {
        const { api } = configureGoals();
        const harness = await RouterTestingHarness.create('/goals');
        const host = page(harness);
        const weight = requiredInput(host, '#goals-editor-weight');
        const loaded = weight.value;
        expect(loaded).toBe(String(GOALS.desiredWeightKg));

        editNumber(weight, Number(weight.max) + BODY_TARGET_INCREMENT);
        redraw(harness);
        expect(weight.validity.rangeOverflow).toBe(true);
        expect(weight.getAttribute('aria-invalid')).toBe('true');

        weight.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        redraw(harness);
        expect(weight.value).toBe(loaded);
        expect(weight.validity.valid).toBe(true);
        expect(weight.getAttribute('aria-invalid')).toBe('false');
        expect(host.querySelector('fd-unsaved-changes-bar')).toBeNull();
        expect(api.updateGoalsStrict).not.toHaveBeenCalled();
    });

    it('shows out-of-range errors and saves corrected body goals in kilograms and centimeters', async () => {
        const { api } = configureGoals();
        TestBed.inject(MeasurementSystemService).setSystem('imperial');
        const harness = await RouterTestingHarness.create('/goals');
        const host = page(harness);
        const weight = requiredInput(host, '#goals-editor-weight');
        const waist = requiredInput(host, '#goals-editor-waist');
        expect(weight.parentElement?.textContent).toContain('GENERAL.UNITS.LB');
        expect(waist.parentElement?.textContent).toContain('GENERAL.UNITS.IN');
        editNumber(weight, Number(weight.max) + IMPERIAL_LIMIT_EXCESS);
        editNumber(waist, Number(waist.max) + IMPERIAL_LIMIT_EXCESS);
        redraw(harness);

        expect(weight.getAttribute('aria-invalid')).toBe('true');
        expect(waist.getAttribute('aria-invalid')).toBe('true');
        expect(host.querySelector('#goals-editor-weight-error')?.textContent).toContain('GOALS_PAGE.EDITOR.BODY_RANGE');
        expect(host.querySelector('#goals-editor-waist-error')?.textContent).toContain('GOALS_PAGE.EDITOR.BODY_RANGE');
        expect(api.updateGoalsStrict).not.toHaveBeenCalled();

        editNumber(weight, IMPERIAL_WEIGHT);
        editNumber(waist, IMPERIAL_WAIST);
        redraw(harness);
        expect(weight.getAttribute('aria-invalid')).toBe('false');
        expect(waist.getAttribute('aria-invalid')).toBe('false');
        expect(weight.validity.stepMismatch).toBe(false);
        expect(waist.validity.stepMismatch).toBe(false);
        waist.blur();
        await harness.fixture.whenStable();

        expect(api.updateGoalsStrict).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ desiredWeightKg: CANONICAL_WEIGHT, desiredWaistCm: CANONICAL_WAIST }),
        );
    });
});

describe('Routed optional body goals', () => {
    it('clears empty weight and waist targets while preserving the calorie and water goals', async () => {
        const { api, reportChange } = configureGoals();
        const persisted = { ...GOALS, desiredWeightKg: null, desiredWaistCm: null };
        api.updateGoalsStrict
            .mockReturnValueOnce(of({ ...GOALS, desiredWeightKg: null, revision: '2' }))
            .mockReturnValueOnce(of({ ...persisted, revision: '3' }));
        TestBed.inject(MeasurementSystemService).setSystem('metric');
        const harness = await RouterTestingHarness.create('/goals');
        const host = page(harness);
        const weight = requiredInput(host, '#goals-editor-weight');
        const waist = requiredInput(host, '#goals-editor-waist');
        expect(weight.value).toBe(String(GOALS.desiredWeightKg));
        expect(waist.value).toBe(String(GOALS.desiredWaistCm));
        for (const input of [weight, waist]) {
            input.focus();
            input.value = '';
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.blur();
            await harness.fixture.whenStable();
        }
        redraw(harness);
        expect(api.updateGoalsStrict.mock.calls).toEqual([
            [{ desiredWeightKg: null, expectedRevision: '1' }],
            [{ desiredWaistCm: null, expectedRevision: '2' }],
        ]);
        expect(reportChange).toHaveBeenCalledTimes(2);
        expect(host.querySelector('fd-unsaved-changes-bar')).toBeNull();
        expect(weight.getAttribute('aria-invalid')).toBe('false');
        expect(waist.getAttribute('aria-invalid')).toBe('false');
    });
});

const WEEKLY_TARGETS: Record<DayCalorieKey, number> = {
    mondayCalories: 2200,
    tuesdayCalories: 2300,
    wednesdayCalories: 1900,
    thursdayCalories: 2100,
    fridayCalories: 2450,
    saturdayCalories: 2600,
    sundayCalories: 0,
};

describe('Routed calorie field corrections', () => {
    it.each([
        { finish: 'blur', weekly: false },
        { finish: 'Enter', weekly: true },
        { finish: 'Escape', weekly: true },
    ])('restores the original calories and proportions after clearing a partial base edit with $finish', async ({ finish, weekly }) => {
        const { api } = configureGoals();
        if (weekly) {
            api.getGoalsStrict.mockReturnValueOnce(
                of({ ...GOALS, ...WEEKLY_TARGETS, calorieCyclingEnabled: true, scaleMacrosWithCalories: true }),
            );
        }
        const harness = await RouterTestingHarness.create('/goals');
        const host = page(harness);
        if (weekly) {
            requiredButton(host, '.week-link fd-ui-button button').click();
            redraw(harness);
        }
        requiredButton(host, 'fd-ui-segmented-toggle button[value="percent"]').click();
        redraw(harness);
        const field = requiredInput(host, '#goals-editor-calories');
        editNumber(field, UPDATED_CALORIES);
        redraw(harness);
        field.value = '';
        field.dispatchEvent(new Event('input', { bubbles: true }));
        redraw(harness);
        expect(field.value).toBe('');
        expect(requiredInput(host, '#goals-editor-protein').value).toBe('22');
        if (finish === 'blur') {
            field.blur();
        } else {
            field.dispatchEvent(new KeyboardEvent('keydown', { key: finish, bubbles: true }));
        }
        await harness.fixture.whenStable();
        redraw(harness);
        expect(field.valueAsNumber).toBe(GOALS.dailyCalorieTarget);
        expect(field.getAttribute('aria-invalid')).toBe('false');
        requiredButton(host, 'fd-ui-segmented-toggle button[value="grams"]').click();
        redraw(harness);
        expect(requiredInput(host, '#goals-editor-protein').valueAsNumber).toBe(GOALS.proteinTarget);
        expect(requiredInput(host, '#goals-editor-fats').valueAsNumber).toBe(GOALS.fatTarget);
        expect(requiredInput(host, '#goals-editor-carbs').valueAsNumber).toBe(GOALS.carbTarget);
        if (weekly) {
            expect(requiredButton(host, '.week-link button[role="switch"]').getAttribute('aria-checked')).toBe('true');
            expectWeeklyTargets(host, WEEKLY_TARGETS);
        }
        expect(api.updateGoalsStrict).not.toHaveBeenCalled();
    });

    it('saves a deliberately entered zero calorie target', async () => {
        const { api } = configureGoals();
        api.updateGoalsStrict.mockReturnValueOnce(of({ ...GOALS, dailyCalorieTarget: 0 }));
        const harness = await RouterTestingHarness.create('/goals');
        const field = requiredInput(page(harness), '#goals-editor-calories');
        editNumber(field, 0);
        field.blur();
        await harness.fixture.whenStable();
        redraw(harness);
        expect(field.valueAsNumber).toBe(0);
        expect(api.updateGoalsStrict).toHaveBeenCalledExactlyOnceWith({ dailyCalorieTarget: 0, expectedRevision: '1' });
    });
});

describe('Routed negative daily calories', () => {
    it.each([
        { selector: '#goals-editor-calories', value: -500 },
        { selector: '#goals-editor-cycling-mondayCalories', value: -0.1 },
    ])('keeps $value out of the plan until corrected in $selector', async ({ selector, value }) => {
        const { api } = configureGoals();
        const week = { ...GOALS, ...WEEKLY_TARGETS, calorieCyclingEnabled: true };
        api.getGoalsStrict.mockReturnValueOnce(of(week));
        api.updateGoalsStrict.mockReturnValueOnce(of({ ...week, mondayCalories: UPDATED_CALORIES }));
        const harness = await RouterTestingHarness.create('/goals');
        const host = page(harness);
        requiredButton(host, 'fd-ui-trend-chart button:first-child').click();
        redraw(harness);
        const field = requiredInput(host, selector);
        editNumber(field, value);
        field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await harness.fixture.whenStable();
        redraw(harness);
        expect(field.valueAsNumber).toBe(value);
        expect(field.getAttribute('aria-invalid')).toBe('true');
        expect(weeklyAction(host, 'GOALS_PAGE.EDITOR.REPEAT_WEEKDAYS').disabled).toBe(true);
        expect(api.updateGoalsStrict).not.toHaveBeenCalled();
        editNumber(field, UPDATED_CALORIES);
        field.blur();
        await harness.fixture.whenStable();
        redraw(harness);
        expect(field.getAttribute('aria-invalid')).toBe('false');
        expect(api.updateGoalsStrict).toHaveBeenCalledExactlyOnceWith({ mondayCalories: UPDATED_CALORIES, expectedRevision: '1' });
    });
});

describe('Routed weekly calorie cycling validation', () => {
    it('keeps an incomplete Monday out of saves and weekday copying until Reset replaces it', async () => {
        const { api } = configureGoals();
        api.getGoalsStrict.mockReturnValueOnce(of({ ...GOALS, ...WEEKLY_TARGETS, calorieCyclingEnabled: true }));
        const harness = await RouterTestingHarness.create('/goals');
        const host = page(harness);
        requiredButton(host, 'fd-ui-trend-chart button:first-child').click();
        redraw(harness);
        const monday = requiredInput(host, '#goals-editor-cycling-mondayCalories');
        const repeat = weeklyAction(host, 'GOALS_PAGE.EDITOR.REPEAT_WEEKDAYS');

        enterIncompleteNumber(monday);
        redraw(harness);
        expect(monday.value).toBe('');
        expect(monday.getAttribute('aria-describedby')).toBe('goals-editor-cycling-error');
        expect(host.querySelector('#goals-editor-cycling-error')?.textContent).toContain('GOALS_PAGE.EDITOR.NUMBER_RANGE');
        expect(repeat.disabled).toBe(true);
        expect(repeat.getAttribute('title')).toBe('GOALS_PAGE.EDITOR.NUMBER_RANGE');
        repeat.click();
        expect(requiredInput(host, '#goals-editor-cycling-tuesdayCalories').value).toBe(String(WEEKLY_TARGETS.tuesdayCalories));
        expect(api.updateGoalsStrict).not.toHaveBeenCalled();

        weeklyAction(host, 'GOALS_PAGE.EDITOR.RESET_DAYS').click();
        redraw(harness);
        expect(visibleWeeklyTargets(host)).toEqual(DAYS_OF_WEEK.map(() => GOALS.dailyCalorieTarget));
        expect(monday.getAttribute('aria-invalid')).toBe('false');
        expect(host.querySelector('#goals-editor-cycling-error')).toBeNull();
        await vi.waitFor(() => {
            expect(api.updateGoalsStrict).toHaveBeenCalledOnce();
        });
        expect(repeat.disabled).toBe(false);
        expect(repeat.getAttribute('title')).toBeNull();
    });

    it('discards hidden incomplete weekday edits when cycling is toggled off and keeps unrelated validation', async () => {
        const { api } = configureGoals();
        api.getGoalsStrict.mockReturnValueOnce(of({ ...GOALS, ...WEEKLY_TARGETS, calorieCyclingEnabled: true }));
        const harness = await RouterTestingHarness.create('/goals');
        const host = page(harness);
        const water = requiredInput(host, '#goals-editor-water');
        const toggle = requiredButton(host, 'fd-goals-cycling-row button[role="switch"]');
        enterIncompleteNumber(requiredInput(host, '#goals-editor-cycling-mondayCalories'));
        enterIncompleteNumber(water);
        redraw(harness);

        toggle.click();
        redraw(harness);
        expect(host.querySelector('fd-goals-cycling-day')).toBeNull();
        expect(water.getAttribute('aria-invalid')).toBe('true');
        expect(api.updateGoalsStrict).not.toHaveBeenCalled();
        toggle.click();
        redraw(harness);
        expectWeeklyTargets(host, WEEKLY_TARGETS);
        expect(host.querySelector('#goals-editor-cycling-error')).toBeNull();
        expect(api.updateGoalsStrict).not.toHaveBeenCalled();

        editNumber(water, GOALS.waterGoal ?? 0);
        redraw(harness);
        expect(host.querySelector('fd-unsaved-changes-bar')).toBeNull();
        expect(api.updateGoalsStrict).not.toHaveBeenCalled();
    });
});

describe('Routed weekly calorie cycling', () => {
    it('copies Monday to weekdays, keeps both weekend targets and saves just the affected days', async () => {
        const { api, reportChange } = configureGoals();
        const original = { ...GOALS, ...WEEKLY_TARGETS, calorieCyclingEnabled: true };
        api.getGoalsStrict.mockReturnValueOnce(of(original));
        const nextWeekday = WEEKLY_TARGETS.mondayCalories;
        const nextTargets = {
            ...WEEKLY_TARGETS,
            mondayCalories: nextWeekday,
            tuesdayCalories: nextWeekday,
            wednesdayCalories: nextWeekday,
            thursdayCalories: nextWeekday,
            fridayCalories: nextWeekday,
        };
        api.updateGoalsStrict.mockReturnValueOnce(of({ ...original, ...nextTargets }));
        const harness = await RouterTestingHarness.create('/goals');
        const host = page(harness);
        expectWeeklyTargets(host, WEEKLY_TARGETS);

        requiredButton(host, 'fd-ui-trend-chart button:first-child').click();
        redraw(harness);
        weeklyAction(host, 'GOALS_PAGE.EDITOR.REPEAT_WEEKDAYS').click();
        redraw(harness);
        expectWeeklyTargets(host, nextTargets);
        await vi.waitFor(() => {
            expect(api.updateGoalsStrict).toHaveBeenCalledOnce();
        });
        await harness.fixture.whenStable();
        redraw(harness);
        expect(api.updateGoalsStrict).toHaveBeenCalledExactlyOnceWith({
            expectedRevision: '1',
            tuesdayCalories: nextWeekday,
            wednesdayCalories: nextWeekday,
            thursdayCalories: nextWeekday,
            fridayCalories: nextWeekday,
        });
        expect(reportChange).toHaveBeenCalledOnce();
        expect(host.querySelector('fd-unsaved-changes-bar')).toBeNull();
        expectWeeklyTargets(host, nextTargets);
    });
});

describe('Routed week reset', () => {
    it('resets the weekly values to the current calorie base and undoes just the reset', async () => {
        const { api, showSuccess, undo } = configureGoals();
        const week = { ...GOALS, ...WEEKLY_TARGETS, calorieCyclingEnabled: true };
        const updated = { ...week, dailyCalorieTarget: UPDATED_CALORIES, revision: '2' };
        const reset = Object.fromEntries(DAYS_OF_WEEK.map(day => [day.key, UPDATED_CALORIES]));
        api.getGoalsStrict.mockReturnValueOnce(of(week));
        api.updateGoalsStrict
            .mockReturnValueOnce(of(updated))
            .mockReturnValueOnce(of({ ...updated, ...reset, revision: '3' }))
            .mockReturnValueOnce(of({ ...updated, revision: '4' }));
        const harness = await RouterTestingHarness.create('/goals');
        const host = page(harness);
        requiredButton(host, '.week-link fd-ui-button button').click();
        redraw(harness);
        const daily = requiredInput(host, '#goals-editor-calories');
        const toggle = requiredButton(host, 'fd-goals-cycling-row button[role="switch"]');
        expect(toggle.getAttribute('aria-checked')).toBe('true');

        editNumber(daily, UPDATED_CALORIES);
        daily.blur();
        await vi.waitFor(() => {
            expect(api.updateGoalsStrict).toHaveBeenCalledOnce();
        });
        redraw(harness);
        weeklyAction(host, 'GOALS_PAGE.EDITOR.RESET_DAYS').click();
        redraw(harness);
        expect(visibleWeeklyTargets(host)).toEqual(DAYS_OF_WEEK.map(() => UPDATED_CALORIES));
        await vi.waitFor(() => {
            expect(api.updateGoalsStrict).toHaveBeenCalledTimes(2);
        });
        expect(api.updateGoalsStrict).toHaveBeenLastCalledWith({ ...reset, expectedRevision: '2' });
        expect(showSuccess).toHaveBeenCalledWith('GOALS_PAGE.WEEK.RESET_DONE', expect.objectContaining({ action: 'GOALS_PAGE.WEEK.UNDO' }));
        undo.notifyAction();
        redraw(harness);
        const savesAfterUndo = 3;
        await vi.waitFor(() => {
            expect(api.updateGoalsStrict).toHaveBeenCalledTimes(savesAfterUndo);
        });
        expect(api.updateGoalsStrict).toHaveBeenLastCalledWith({ ...WEEKLY_TARGETS, expectedRevision: '3' });
        expectWeeklyTargets(host, WEEKLY_TARGETS);
        toggle.click();
        redraw(harness);
        expect(host.querySelector('fd-goals-cycling-day')).toBeNull();
        toggle.click();
        redraw(harness);
        expectWeeklyTargets(host, WEEKLY_TARGETS);
        expect(host.querySelector('fd-unsaved-changes-bar')).toBeNull();
    });
});

describe('Routed weekend nutrition targets', () => {
    it('scales the selected day without changing base grams or fiber, then copies Saturday to Sunday', async () => {
        const { api } = configureGoals();
        const week = { ...GOALS, ...WEEKLY_TARGETS, calorieCyclingEnabled: true };
        const scaled = { ...week, scaleMacrosWithCalories: true, revision: '2' };
        const copied = { ...scaled, sundayCalories: week.saturdayCalories, revision: '3' };
        api.getGoalsStrict.mockReturnValueOnce(of(week));
        api.updateGoalsStrict.mockReturnValueOnce(of(scaled)).mockReturnValueOnce(of(copied));
        const harness = await RouterTestingHarness.create('/goals');
        const host = page(harness);
        const saturday = requiredButton(host, 'fd-ui-trend-chart button:nth-last-child(2)');
        saturday.click();
        redraw(harness);
        const calories = requiredInput(host, '#goals-editor-calories');
        const protein = requiredInput(host, '#goals-editor-protein');
        const fiber = requiredInput(host, '#goals-editor-fiber');
        expect(calories.valueAsNumber).toBe(week.saturdayCalories);
        expect(protein.valueAsNumber).toBe(GOALS.proteinTarget);
        requiredButton(host, '.week-link button[role="switch"]').click();
        redraw(harness);
        await vi.waitFor(() => {
            expect(api.updateGoalsStrict).toHaveBeenCalledExactlyOnceWith({
                scaleMacrosWithCalories: true,
                expectedRevision: '1',
            });
        });
        expect(protein.disabled).toBe(true);
        expect(protein.value).toBe('153.35');
        expect(fiber.disabled).toBe(false);
        expect(fiber.valueAsNumber).toBe(GOALS.fiberTarget);
        requiredButton(host, 'fd-ui-trend-chart button:last-child').click();
        redraw(harness);
        expect(calories.valueAsNumber).toBe(0);
        expect(protein.valueAsNumber).toBe(0);
        expect(fiber.valueAsNumber).toBe(GOALS.fiberTarget);
        requiredButton(host, '.week-link fd-ui-button button').click();
        redraw(harness);
        expect(protein.disabled).toBe(false);
        expect(protein.valueAsNumber).toBe(GOALS.proteinTarget);
        expect(calories.valueAsNumber).toBe(GOALS.dailyCalorieTarget);
        saturday.click();
        redraw(harness);
        expect(calories.valueAsNumber).toBe(week.saturdayCalories);
        weeklyAction(host, 'GOALS_PAGE.EDITOR.REPEAT_WEEKEND').click();
        redraw(harness);
        await vi.waitFor(() => {
            expect(api.updateGoalsStrict).toHaveBeenCalledTimes(2);
        });
        expect(api.updateGoalsStrict).toHaveBeenLastCalledWith({ sundayCalories: week.saturdayCalories, expectedRevision: '2' });
        expectWeeklyTargets(host, { ...WEEKLY_TARGETS, sundayCalories: week.saturdayCalories });
    });
});

function weeklyAction(host: HTMLElement, label: string): HTMLButtonElement {
    const button = Array.from(host.querySelectorAll<HTMLButtonElement>('.week-heading__reset button, .day-panel__copy button')).find(
        action => action.textContent.includes(label),
    );
    if (button === undefined) {
        throw new Error(`Expected a weekly goal action ${label}`);
    }
    return button;
}

function expectWeeklyTargets(host: HTMLElement, targets: Record<DayCalorieKey, number>): void {
    expect(visibleWeeklyTargets(host)).toEqual(DAYS_OF_WEEK.map(day => targets[day.key]));
}

function visibleWeeklyTargets(host: HTMLElement): number[] {
    return DAYS_OF_WEEK.map(day => requiredInput(host, `#goals-editor-cycling-${day.key}`).valueAsNumber);
}
