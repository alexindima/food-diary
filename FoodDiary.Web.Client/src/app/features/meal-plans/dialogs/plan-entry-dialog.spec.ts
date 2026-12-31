import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { RECIPE_LOOKUP } from '../../recipes/contracts/recipe-lookup';
import { type MealPlanDiaryEntry, MealPlanDiaryFacade } from '../lib/meal-plan-diary.facade';
import { plannedMealTypeFromStored, plannedServingsFromStored } from '../models/meal-plan-values';
import { PlanEntryDialogComponent, type PlanEntryDialogData } from './plan-entry-dialog';

const saved: MealPlanDiaryEntry = {
    mealId: entityId<'meal'>('logged'),
    canRemoveFromPlan: true,
    planMealId: entityId<'meal-plan-meal'>('planned'),
    recipeId: entityId<'recipe'>('recipe'),
    date: calendarDate('2028-02-29'),
    revision: 'v1',
    servings: 1,
    caloriesPerServing: 200,
    proteinsPerServing: 12,
    fatsPerServing: 0,
    carbsPerServing: null,
};

type EntryHarness = {
    host: HTMLElement;
    descriptionAsync: () => Promise<string>;
    submit: () => void;
    nutrition: () => string[];
    decrease: () => void;
    click: (key: string) => void;
    save: Mock<MealPlanDiaryFacade['save']>;
    remove: Mock<MealPlanDiaryFacade['remove']>;
    close: Mock;
    toast: { success: Mock; error: Mock };
};

function entryData(entry: MealPlanDiaryEntry | null, date: string, servings: number): PlanEntryDialogData {
    return {
        date,
        caption: 'Today',
        readonly: false,
        meal: {
            id: saved.planMealId,
            recipeId: saved.recipeId,
            mealType: plannedMealTypeFromStored('Lunch'),
            mealTypeKey: 'MEAL_PLANS.MEAL_TYPE.LUNCH',
            image: 'assets/images/meal-plans/plate-0.svg',
            servingLabel: 'MEAL_PLANS.UI.SERVINGS_FEW',
            servings: plannedServingsFromStored(servings),
            calories: 800,
            nutritionItems: [{ value: 800, prefix: '', unitKey: 'GENERAL.UNITS.KCAL' }],
            comparison: null,
            entry,
        },
    };
}

function openDialog(entry: MealPlanDiaryEntry | null, date: string = saved.date, servings = 2, missingRecipe = false): EntryHarness {
    const save = vi.fn<MealPlanDiaryFacade['save']>();
    const remove = vi.fn<MealPlanDiaryFacade['remove']>();
    const close = vi.fn();
    const toast = { success: vi.fn(), error: vi.fn() };
    const data = entryData(entry, date, servings);
    TestBed.configureTestingModule({
        imports: [PlanEntryDialogComponent],
        providers: [
            provideTranslateTesting(),
            { provide: FD_UI_DIALOG_DATA, useValue: data },
            { provide: FdUiDialogRef, useValue: { close, acquireDismissalLock: (): Mock => vi.fn() } },
            { provide: FdUiToastService, useValue: toast },
            { provide: MealPlanDiaryFacade, useValue: { save, remove } },
            {
                provide: RECIPE_LOOKUP,
                useValue: {
                    getById: vi.fn().mockReturnValue(
                        missingRecipe
                            ? throwError(() => new Error('Unavailable recipe'))
                            : of({
                                  steps: [
                                      { ingredients: [{ productName: 'Rice' }, { nestedRecipeName: 'Sauce' }] },
                                      { ingredients: [{ textName: 'Salt' }, { productName: 'Rice' }, {}] },
                                  ],
                              }),
                    ),
                },
            },
        ],
    });
    const fixture = TestBed.createComponent(PlanEntryDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return {
        host,
        save,
        remove,
        close,
        toast,
        click: (key: string): void => {
            const button = [...host.querySelectorAll('button')].find(item => item.textContent.includes(`MEAL_PLANS.UI.${key}`));
            if (button === undefined) {
                throw new Error(`Missing action ${key}`);
            }
            button.click();
            fixture.detectChanges();
        },
        descriptionAsync: async (): Promise<string> => {
            await fixture.whenStable();
            fixture.detectChanges();
            return host.querySelector('.dish p')?.textContent ?? '';
        },
        submit: (): void => {
            fixture.debugElement.query(By.css('[fdUiDialogFooter] fd-ui-button:last-child')).triggerEventHandler('click');
        },
        nutrition: (): string[] => Array.from(host.querySelectorAll('.nutrition strong'), element => element.textContent.trim()),
        decrease: (): void => {
            requiredItem(host.querySelectorAll<HTMLButtonElement>('.step button'), 0).click();
            fixture.detectChanges();
        },
    };
}

describe('PlanEntryDialogComponent', () => {
    it('offers a link to the saved day instead of removing a recipe with diary-only details', () => {
        const dialog = openDialog({ ...saved, canRemoveFromPlan: false });
        expect(dialog.host.textContent).toContain('MEAL_PLANS.UI.REMOVE_IN_DIARY');
        const buttons = Array.from(dialog.host.querySelectorAll('button'), button => button.textContent.trim());
        expect(buttons).not.toContain('MEAL_PLANS.UI.REMOVE');
        dialog.click('OPEN_DIARY');
        expect(dialog.close).toHaveBeenCalledExactlyOnceWith({ openDiary: saved.date });
        expect(dialog.remove).not.toHaveBeenCalled();
        expect(dialog.save).not.toHaveBeenCalled();
    });

    it('preserves calories for a legacy zero portion and omits ingredients if lookup fails', async () => {
        const dialog = openDialog(null, saved.date, 0, true);
        await expect(dialog.descriptionAsync()).resolves.toBe('');
        expect(dialog.nutrition()).toEqual(['800 GENERAL.UNITS.KCAL']);
        dialog.decrease();
        expect(dialog.nutrition()).toEqual(['400 GENERAL.UNITS.KCAL']);
    });
    it('shows ingredient names once across steps and ignores a second submission while saving', async () => {
        const dialog = openDialog(null);
        await expect(dialog.descriptionAsync()).resolves.toBe('Rice, Sauce, Salt');
        const pending = new Subject<MealPlanDiaryEntry>();
        dialog.save.mockReturnValue(pending);
        dialog.click('ADD');
        dialog.submit();
        expect(dialog.save).toHaveBeenCalledOnce();
        pending.next(saved);
        pending.complete();
        expect(dialog.close).toHaveBeenCalledExactlyOnceWith('reloadDiary');
    });

    it('does not write when no calendar date is available', () => {
        const dialog = openDialog(null, '');
        dialog.click('ADD');
        expect(dialog.save).not.toHaveBeenCalled();
        expect(dialog.close).not.toHaveBeenCalled();
    });

    it('scales an existing portion from its saved recipe, including zeros and excluding unknown values', () => {
        const dialog = openDialog(saved);
        expect(dialog.nutrition()).toEqual(['200 GENERAL.UNITS.KCAL', '12 GENERAL.UNITS.G', '0 GENERAL.UNITS.G']);
        dialog.decrease();
        expect(dialog.nutrition()).toEqual(['100 GENERAL.UNITS.KCAL', '6 GENERAL.UNITS.G', '0 GENERAL.UNITS.G']);
    });

    it('uses the current plan for a new entry and counts planned servings only once', () => {
        const dialog = openDialog(null);
        expect(dialog.nutrition()).toEqual(['800 GENERAL.UNITS.KCAL']);
        dialog.decrease();
        expect(dialog.nutrition()).toEqual(['600 GENERAL.UNITS.KCAL']);
    });
});

describe('PlanEntryDialogComponent conflicts', () => {
    it.each([
        { action: 'SAVE', entry: saved, code: 'Meal.Changed', message: 'ENTRY_CONFLICT', result: 'reloadDiary' },
        { action: 'ADD', entry: null, code: 'Meal.Changed', message: 'ADD_CONFLICT', result: 'reloadPlan' },
        { action: 'ADD', entry: null, code: 'Recipe.ServingConflict', message: 'RECIPE_CONFLICT', result: 'reloadPlan' },
    ])('refreshes the source of $code on $action without retrying', ({ entry, action, code, message, result }) => {
        const dialog = openDialog(entry);
        dialog.save.mockReturnValue(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict, error: { error: code } })));
        dialog.click(action);
        expect(dialog.save).toHaveBeenCalledOnce();
        expect(dialog.toast.error).toHaveBeenCalledExactlyOnceWith(`MEAL_PLANS.UI.${message}`);
        expect(dialog.toast.success).not.toHaveBeenCalled();
        expect(dialog.close).toHaveBeenCalledExactlyOnceWith(result);
    });

    it.each([HttpStatusCode.Conflict, HttpStatusCode.NotFound])('refreshes an already modified or removed entry on delete (%s)', status => {
        const dialog = openDialog(saved);
        dialog.remove.mockReturnValue(throwError(() => new HttpErrorResponse({ status })));
        dialog.click('REMOVE');
        dialog.click('REMOVE');
        expect(dialog.remove).toHaveBeenCalledExactlyOnceWith(saved);
        expect(dialog.toast.error).toHaveBeenCalledExactlyOnceWith('MEAL_PLANS.UI.ENTRY_CONFLICT');
        expect(dialog.toast.success).not.toHaveBeenCalled();
        expect(dialog.close).toHaveBeenCalledExactlyOnceWith('reloadDiary');
    });

    it('keeps edited portions available for retry after a network failure', () => {
        const dialog = openDialog(saved);
        dialog.save.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
        dialog.decrease();
        dialog.click('SAVE');
        expect(dialog.close).not.toHaveBeenCalled();
        expect(dialog.toast.error).toHaveBeenCalledWith('MEAL_PLANS.UI.WRITE_ERROR');
        expect(dialog.nutrition()[0]).toBe('100 GENERAL.UNITS.KCAL');
    });
});
