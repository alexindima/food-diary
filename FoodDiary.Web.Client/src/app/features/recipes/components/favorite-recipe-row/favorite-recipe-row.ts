import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { createImageFailureState, FdUiButtonComponent, FdUiFocusWhenDirective, FdUiHintDirective, FdUiIconComponent } from 'fd-ui-kit';

import { NutrientBadgesComponent } from '../../../../components/shared/nutrient-badges/nutrient-badges';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { recipeNutrientPerServing } from '../../../../shared/lib/recipe-nutrition-display.utils';
import type { FavoriteRecipe } from '../../../../shared/models/recipe.data';
import { resolveServingsUnitKey } from '../../lib/recipe-servings.utils';

@Component({
    selector: 'fd-favorite-recipe-row',
    imports: [
        FdUiFocusWhenDirective,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiHintDirective,
        FdUiIconComponent,
        NutrientBadgesComponent,
        LocalizedNumberPipe,
    ],
    templateUrl: './favorite-recipe-row.html',
    styleUrl: './favorite-recipe-row.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FavoriteRecipeRowComponent {
    public readonly recipe = input.required<FavoriteRecipe>();
    public readonly remove = output<FavoriteRecipe>();
    public readonly removed = input(false);
    public readonly restoring = input(false);
    public readonly restoreFailed = input(false);
    public readonly restore = output<FavoriteRecipe>();
    protected readonly undoMessageKey = computed(() =>
        this.restoreFailed() ? 'RECIPE_FAVORITES.RESTORE_ERROR' : 'RECIPE_FAVORITES.REMOVED',
    );
    public readonly focusRequested = input(false);
    public readonly focusHandled = output();

    public readonly removing = input(false);
    public readonly loading = input(false);
    public readonly disabled = input(false);
    public readonly add = output<FavoriteRecipe>();
    protected readonly locale = injectCurrentLanguage();
    protected readonly servingsUnitKey = computed(() => resolveServingsUnitKey(this.recipe().servings, this.locale()));
    protected readonly calories = computed(() => recipeNutrientPerServing(this.recipe().totalCalories, this.recipe().servings));
    protected readonly nutrition = computed(() => {
        const recipe = this.recipe();
        return {
            proteins: recipeNutrientPerServing(recipe.totalProteins, recipe.servings) ?? 0,
            fats: recipeNutrientPerServing(recipe.totalFats, recipe.servings) ?? 0,
            carbs: recipeNutrientPerServing(recipe.totalCarbs, recipe.servings) ?? 0,
            fiber: recipeNutrientPerServing(recipe.totalFiber, recipe.servings) ?? 0,
        };
    });
    protected readonly name = computed(() => {
        const name = this.recipe().name?.trim();
        return name !== undefined && name.length > 0 ? name : this.recipe().recipeName;
    });
    protected readonly composition = computed(() => this.recipe().ingredientNames?.join(', ') ?? '');
    private readonly imageFailures = createImageFailureState(() => [this.recipe().imageUrl?.trim()]);
    protected readonly images = computed(() => {
        const cover = this.recipe().imageUrl?.trim();
        const failed = this.imageFailures.unavailable();
        if (cover !== undefined && cover.length > 0 && !failed.has(cover)) {
            return [cover];
        }
        return [];
    });
    protected imageFailed(url: string): void {
        this.imageFailures.markFailed(url);
    }
}
