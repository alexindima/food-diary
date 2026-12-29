import { TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { type Observable, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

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

function openDialog(entry: MealPlanDiaryEntry | null): { nutrition: () => string[]; decrease: () => void } {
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
            { provide: FdUiDialogRef, useValue: {} },
            { provide: MealPlanDiaryFacade, useValue: {} },
            { provide: RECIPE_LOOKUP, useValue: { getById: (): Observable<null> => of(null) } },
        ],
    });
    const fixture = TestBed.createComponent(PlanEntryDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return {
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
});
