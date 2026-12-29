import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiHintDirective, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { type RecipeCategory, recipeCategoryKey } from '../../../../shared/models/recipe-category';
import { type CatalogNutrition, servingNutrition } from '../../lib/catalog-nutrition';
import type { PublicRecipe } from '../../models/public-recipe.data';

const illustrations: Partial<Record<RecipeCategory, string>> = {
    breakfast: '1',
    soups: '6',
    salads: '3',
    main_courses: '2',
    side_dishes: '5',
    pasta: '0',
    snacks: '1',
    sandwiches: '2',
    appetizers: '3',
};

function portionSummary(
    nutrition: CatalogNutrition | null,
    remaining: CatalogNutrition | null,
): { label: string; value: number; matched: boolean } | null {
    if (nutrition === null || remaining === null) {
        return null;
    }
    const differences = [
        { label: 'PUBLIC_RECIPES.CARD.CALORIES_OVER', value: nutrition.calories - remaining.calories },
        { label: 'PUBLIC_RECIPES.CARD.FAT_OVER', value: nutrition.fat - remaining.fat },
        { label: 'PUBLIC_RECIPES.CARD.CARBS_OVER', value: nutrition.carbs - remaining.carbs },
        { label: 'PUBLIC_RECIPES.CARD.PROTEIN_LEFT', value: remaining.protein - nutrition.protein },
    ];
    const pending = differences.find(item => item.value > 0);
    return pending !== undefined
        ? { ...pending, matched: false }
        : { label: 'PUBLIC_RECIPES.CARD.CALORIES_LEFT', value: remaining.calories - nutrition.calories, matched: true };
}

@Component({
    selector: 'fd-public-recipe-card',
    imports: [DecimalPipe, RouterLink, TranslatePipe, FdUiButtonComponent, FdUiHintDirective, FdUiIconComponent],
    templateUrl: './public-card.html',
    styleUrl: './public-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicRecipeCardComponent {
    protected readonly locale = injectCurrentLanguage();

    public readonly recipe = input.required<PublicRecipe>();
    public readonly priority = input(false);
    public readonly saved = input(false);
    public readonly busy = input(false);
    public readonly remaining = input<CatalogNutrition | null>(null);
    public readonly portions = input(1);
    public readonly allowAdd = input(false);
    public readonly favoriteRequested = output();
    public readonly portionRequested = output();

    protected readonly categoryKey = computed(() => recipeCategoryKey(this.recipe().category));
    protected readonly time = computed(() => {
        const { prepTime, cookTime } = this.recipe();
        return prepTime === null && cookTime === null ? null : (prepTime ?? 0) + (cookTime ?? 0);
    });
    protected readonly nutrition = computed(() => servingNutrition(this.recipe(), this.portions()));
    protected readonly summary = computed(() => portionSummary(this.nutrition(), this.remaining()));
    protected readonly canAdd = computed(() => this.allowAdd() && this.nutrition() !== null);
    protected readonly showFooter = computed(() => this.canAdd() || this.summary() !== null);
    protected readonly favoriteLabel = computed(() => (this.saved() ? 'PUBLIC_RECIPES.UNSAVE' : 'PUBLIC_RECIPES.SAVE'));
    protected readonly portionKey = computed(() => (this.portions() === 1 ? 'PUBLIC_RECIPES.PER_SERVING' : 'PUBLIC_RECIPES.CARD.HALF'));
    protected readonly missingLabel = computed(() =>
        this.recipe().totalCalories === null ? 'PUBLIC_RECIPES.NO_NUTRITION' : 'PUBLIC_RECIPES.PARTIAL_SHORT',
    );
    protected readonly placeholder = computed(() => {
        const plate = illustrations[this.recipe().category ?? 'other'] ?? '4';
        return `url('/assets/images/meal-plans/plate-${plate}.svg')`;
    });
    protected readonly imageState = linkedSignal({
        source: () => this.recipe().imageUrl,
        computation: (): 'loading' | 'loaded' | 'error' => 'loading',
    });
    protected readonly hasImage = computed(() => Boolean(this.recipe().imageUrl?.trim()) && this.imageState() !== 'error');
    protected readonly loading = computed(() => this.hasImage() && this.imageState() === 'loading');
}
