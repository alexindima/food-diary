import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { map } from 'rxjs';

import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../shared/i18n/localized-number.pipe';
import { roundNutrient } from '../../../shared/lib/nutrition-form.utils';
import { RECIPE_LOOKUP } from '../../recipes/contracts/recipe-lookup';
import { MealPlanDiaryFacade } from '../lib/meal-plan-diary.facade';
import { buildMealNutritionItems } from '../lib/meal-plan-view.mapper';
import type { MenuMeal } from '../lib/plan-calendar';
import { injectPlanAction } from './plan-action';
export type PlanEntryDialogData = { meal: MenuMeal; date: string; caption: string; readonly: boolean };
const MAX_SERVINGS = 100;
const PORTION_STEP = 0.5;

@Component({
    selector: 'fd-plan-entry-dialog',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiDialogComponent, FdUiDialogFooterDirective, NgOptimizedImage, LocalizedNumberPipe],
    templateUrl: './plan-entry-dialog.html',
    styleUrl: './plan-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlanEntryDialogComponent {
    protected readonly data = inject<PlanEntryDialogData>(FD_UI_DIALOG_DATA);
    protected readonly ref = inject<FdUiDialogRef<PlanEntryDialogComponent, boolean>>(FdUiDialogRef);
    private readonly diary = inject(MealPlanDiaryFacade);
    private readonly lookup = inject(RECIPE_LOOKUP);

    protected readonly language = injectCurrentLanguage();

    protected readonly action = injectPlanAction(this.ref);

    protected readonly meal = this.data.meal;
    private readonly plannedServings = this.meal.servings > 0 ? this.meal.servings : 1;
    protected readonly servings = signal<number>(this.meal.entry?.servings ?? this.plannedServings);
    protected readonly max = MAX_SERVINGS;
    protected readonly step = PORTION_STEP;
    protected readonly recipe = rxResource({ stream: () => this.lookup.getById(this.meal.recipeId) });
    protected readonly ingredients = computed(() => {
        const steps = this.recipe.hasValue() ? this.recipe.value()?.steps : undefined;
        return [
            ...new Set(
                (steps ?? [])
                    .flatMap(step => step.ingredients.map(item => item.productName ?? item.nestedRecipeName ?? item.textName))
                    .filter(Boolean),
            ),
        ].join(', ');
    });
    protected readonly nutrition = computed(() => {
        const entry = this.meal.entry;
        const servings = this.servings();
        if (entry === null) {
            return this.meal.nutritionItems.map(item => ({
                ...item,
                value: roundNutrient((item.value * servings) / this.plannedServings),
            }));
        }
        // The diary keeps the serving as recorded, even after a recipe edit.
        return buildMealNutritionItems({
            calories: entry.caloriesPerServing,
            proteins: entry.proteinsPerServing,
            fats: entry.fatsPerServing,
            carbs: entry.carbsPerServing,
        }).map(item => ({ ...item, value: roundNutrient(item.value * servings) }));
    });
    protected readonly confirming = signal(false);
    protected adjust(step: number): void {
        this.servings.update(current => Math.max(PORTION_STEP, Math.min(MAX_SERVINGS, current + step)));
    }
    protected save(): void {
        if (this.data.readonly || this.data.date.length === 0) {
            return;
        }
        const entry = this.meal.entry;
        if (entry !== null && this.confirming()) {
            this.action.submit(this.diary.remove(entry).pipe(map(() => true)), 'MEAL_PLANS.UI.WRITE_ERROR', 'MEAL_PLANS.UI.REMOVED');
            return;
        }
        this.action.submit(
            this.diary.save(this.meal, this.data.date, this.servings(), entry).pipe(map(() => true)),
            'MEAL_PLANS.UI.WRITE_ERROR',
            'MEAL_PLANS.UI.SAVED',
        );
    }
}
