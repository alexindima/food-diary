import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { type Observable, of, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { RECIPE_LOOKUP } from '../../recipes/contracts/recipe-lookup';
import { type MealPlanDiaryEntry, MealPlanDiaryFacade } from '../lib/meal-plan-diary.facade';
import { plannedMealTypeFromStored, plannedServings } from '../models/meal-plan-values';
import { PlanEntryDialogComponent, type PlanEntryDialogData } from './plan-entry-dialog';

const saved: MealPlanDiaryEntry = {
    mealId: entityId<'meal'>('logged'),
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

function openDialog(entry: MealPlanDiaryEntry | null): {
    nutrition: () => string[];
    decrease: () => void;
    click: (key: string) => void;
    save: Mock<MealPlanDiaryFacade['save']>;
    remove: Mock<MealPlanDiaryFacade['remove']>;
    close: Mock;
    toast: { success: Mock; error: Mock };
} {
    const save = vi.fn<MealPlanDiaryFacade['save']>();
    const remove = vi.fn<MealPlanDiaryFacade['remove']>();
    const close = vi.fn();
    const toast = { success: vi.fn(), error: vi.fn() };
    const data: PlanEntryDialogData = {
        date: saved.date,
        caption: 'Today',
        readonly: false,
        meal: {
            id: saved.planMealId,
            recipeId: saved.recipeId,
            mealType: plannedMealTypeFromStored('Lunch'),
            mealTypeKey: 'MEAL_PLANS.MEAL_TYPE.LUNCH',
            image: 'assets/images/meal-plans/plate-0.svg',
            servingLabel: 'MEAL_PLANS.UI.SERVINGS_FEW',
            servings: plannedServings(2),
            calories: 800,
            nutritionItems: [{ value: 800, prefix: '', unitKey: 'GENERAL.UNITS.KCAL' }],
            comparison: null,
            entry,
        },
    };
    TestBed.configureTestingModule({
        imports: [PlanEntryDialogComponent],
        providers: [
            provideTranslateTesting(),
            { provide: FD_UI_DIALOG_DATA, useValue: data },
            { provide: FdUiDialogRef, useValue: { close, acquireDismissalLock: (): Mock => vi.fn() } },
            { provide: FdUiToastService, useValue: toast },
            { provide: MealPlanDiaryFacade, useValue: { save, remove } },
            { provide: RECIPE_LOOKUP, useValue: { getById: (): Observable<null> => of(null) } },
        ],
    });
    const fixture = TestBed.createComponent(PlanEntryDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return {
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
        nutrition: (): string[] => Array.from(host.querySelectorAll('.nutrition strong'), element => element.textContent.trim()),
        decrease: (): void => {
            requiredItem(host.querySelectorAll<HTMLButtonElement>('.step button'), 0).click();
            fixture.detectChanges();
        },
    };
}

describe('PlanEntryDialogComponent', () => {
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

    it.each([
        { action: 'SAVE', entry: saved, code: 'Meal.Changed', message: 'ENTRY_CONFLICT', result: 'reloadDiary' },
        { action: 'ADD', entry: null, code: 'Meal.Changed', message: 'ENTRY_CONFLICT', result: 'reloadDiary' },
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
