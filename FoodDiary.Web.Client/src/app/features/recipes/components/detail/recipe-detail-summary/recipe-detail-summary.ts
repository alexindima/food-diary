import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiHintDirective, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { resolveRussianPluralCategory } from '../../../../../shared/i18n/russian-plural.utils';
import type { Recipe } from '../../../../../shared/models/recipe.data';
import { canWeighRecipe } from '../../../lib/recipe-weight';
import type { RecipeDetailViewModel } from '../recipe-detail-lib/recipe-detail-nutrition.mapper';

@Component({
    selector: 'fd-recipe-detail-summary',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiHintDirective, FdUiIconComponent, LocalizedNumberPipe],
    templateUrl: './recipe-detail-summary.html',
    styleUrl: './recipe-detail-summary.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeDetailSummaryComponent {
    protected readonly canWeigh = computed(() => canWeighRecipe(this.recipe()));
    protected readonly locale = injectCurrentLanguage();
    public readonly recipe = input.required<Recipe>();
    public readonly weigh = output();
    public readonly detail = input.required<RecipeDetailViewModel>();
    protected readonly gramsPerServing = computed(() => {
        const { cookedWeightGrams, servings } = this.recipe();
        return typeof cookedWeightGrams === 'number' && Number.isFinite(cookedWeightGrams) && cookedWeightGrams > 0 && servings > 0
            ? cookedWeightGrams / servings
            : null;
    });
    protected readonly qualityHintKey = computed(() => `QUALITY.${this.detail().qualityGrade.toUpperCase()}`);
    protected readonly countKey = computed(() => {
        const count = this.detail().ingredientCount;
        const category = this.locale() === 'ru' ? resolveRussianPluralCategory(count) : count === 1 ? 'one' : 'many';
        return `RECIPE_DETAIL.COUNT_${category.toUpperCase()}`;
    });
    protected readonly hasNutrition = computed(() => typeof (this.recipe().manualCalories ?? this.recipe().totalCalories) === 'number');
}
