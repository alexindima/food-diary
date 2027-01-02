import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardSurfaceDirective,
    FdUiHintDirective,
    FdUiIconComponent,
    FdUiMenuComponent,
    FdUiMenuItemComponent,
    FdUiMenuTriggerDirective,
} from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../../../shared/i18n/inject-current-language';
import { injectRecipeGallery } from '../../../../../../shared/lib/recipe-gallery';
import { recipeNutrientPerServing } from '../../../../../../shared/lib/recipe-nutrition-display.utils';
import { type Recipe, RecipeVisibility } from '../../../../../../shared/models/recipe.data';
import { recipeCategoryKey } from '../../../../../../shared/models/recipe-category';
import { recipeIllustration } from '../../../../lib/recipe-illustration';
import { canWeighRecipe } from '../../../../lib/recipe-weight';

@Component({
    selector: 'fd-recipe-library-card',
    imports: [
        FdUiCardSurfaceDirective,
        DecimalPipe,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiHintDirective,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
    ],
    templateUrl: './recipe-library-card.html',
    styleUrl: './recipe-library-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeLibraryCardComponent {
    public readonly recipe = input.required<Recipe>();
    public readonly compact = input(false);
    public readonly busy = input(false);
    public readonly open = output();
    public readonly add = output();
    public readonly addToPlan = output();
    public readonly favorite = output();
    public readonly cook = output();
    public readonly edit = output();
    public readonly weigh = output();
    public readonly createFrom = output();
    protected readonly editActions = computed(() => {
        const recipe = this.recipe();
        const actions = [];
        if (canWeighRecipe(recipe)) {
            const label = (recipe.cookedWeightGrams ?? 0) > 0 ? 'RECIPE_MANAGE.QUICK_WEIGHT.EDIT' : 'RECIPE_MANAGE.QUICK_WEIGHT.ADD';
            actions.push({ icon: 'scale', label, event: this.weigh });
        }
        if (recipe.isOwnedByCurrentUser && recipe.usageCount === 0) {
            actions.push({ icon: 'edit', label: 'RECIPE_LIST.EDIT', event: this.edit });
        }
        return actions;
    });
    protected readonly locale = injectCurrentLanguage();
    protected readonly gallery = injectRecipeGallery(this.recipe);
    protected readonly failed = linkedSignal({ source: this.gallery.displayImage, computation: () => false });
    protected readonly placeholder = computed(() => recipeIllustration(this.recipe().category, this.recipe().id));
    protected readonly savedLabel = computed(() =>
        this.recipe().isFavorite === true ? 'RECIPE_DETAIL.REMOVE_FAVORITE' : 'RECIPE_DETAIL.ADD_FAVORITE',
    );
    protected readonly status = computed(() => {
        const r = this.recipe();
        if (!r.isOwnedByCurrentUser) {
            return null;
        }
        if (r.publicationStatus !== null && r.publicationStatus !== undefined) {
            return `RECIPE_PUBLICATION.${r.publicationStatus}`;
        }
        return r.visibility === RecipeVisibility.Public ? 'RECIPE_LIST.PUBLISHED' : null;
    });
    protected readonly facts = computed(() => {
        const r = this.recipe();
        const serving = (amount: number | null | undefined, manual: number | null | undefined): number | null =>
            recipeNutrientPerServing(r.isNutritionAutoCalculated ? amount : (manual ?? amount), r.servings);
        return {
            category: recipeCategoryKey(r.category),
            minutes: (r.prepTime ?? 0) + (r.cookTime ?? 0),
            calories: serving(r.totalCalories, r.manualCalories),
            protein: serving(r.totalProteins, r.manualProteins),
            fat: serving(r.totalFats, r.manualFats),
            carbs: serving(r.totalCarbs, r.manualCarbs),
            incomplete: (r.missingIngredientCount ?? 0) > 0,
        };
    });
}
