import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardSurfaceDirective, FdUiHintDirective, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { scaledRecipeNutrition } from '../../../meals/contracts/quick-meal';
import { cookedGramsPerServing } from '../../lib/recipe-weight';
import type { PublicRecipe } from '../../models/public-recipe.data';

@Component({
    selector: 'fd-public-nutrition',
    imports: [FdUiCardSurfaceDirective, LocalizedNumberPipe, TranslatePipe, FdUiButtonComponent, FdUiHintDirective, FdUiIconComponent],
    templateUrl: './public-nutrition.html',
    styleUrl: './public-nutrition.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicNutritionComponent {
    public readonly recipe = input.required<PublicRecipe>();
    protected readonly language = injectCurrentLanguage();
    protected readonly grams = computed(() => cookedGramsPerServing(this.recipe()));
    protected readonly partialHint = computed(() => {
        const recipe = this.recipe();
        const names = recipe.missingIngredientNames ?? [];
        const total = recipe.steps.reduce((count, step) => count + step.ingredients.length, 0);
        const complete = names.length === recipe.missingIngredientCount && total >= names.length;
        const key = complete ? 'PARTIAL_HINT_NAMES' : names.length > 0 ? 'PARTIAL_HINT_SOME_NAMES' : 'PARTIAL_HINT';
        return { key: `PUBLIC_RECIPES.${key}`, params: { count: recipe.missingIngredientCount, total, names: names.join(', ') } };
    });
    protected readonly nutrients = computed(() => {
        const recipe = this.recipe();
        const serving = scaledRecipeNutrition(recipe, 1 / recipe.servings);
        return [
            { key: 'CALORIES', value: serving.calories, unit: 'PUBLIC_RECIPES.KCAL' },
            { key: 'PROTEINS', value: serving.proteins, unit: 'PUBLIC_RECIPE_UNITS.GRAMS' },
            { key: 'FATS', value: serving.fats, unit: 'PUBLIC_RECIPE_UNITS.GRAMS' },
            { key: 'CARBS', value: serving.carbs, unit: 'PUBLIC_RECIPE_UNITS.GRAMS' },
            { key: 'FIBER', value: serving.fiber, unit: 'PUBLIC_RECIPE_UNITS.GRAMS' },
            { key: 'ALCOHOL', value: serving.alcohol, unit: 'PUBLIC_RECIPE_UNITS.GRAMS' },
        ];
    });
    protected readonly hasNutrition = computed(() => this.nutrients().some(nutrient => nutrient.value !== null));
    protected readonly isPartial = computed(() => this.hasNutrition() && this.recipe().missingIngredientCount > 0);
}
