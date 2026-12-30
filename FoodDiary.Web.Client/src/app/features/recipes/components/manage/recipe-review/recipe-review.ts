import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { injectImagePreviews } from '../../../../../shared/lib/image-owner-preview';
import type { RecipeFormValues } from '../recipe-manage-lib/recipe-manage.types';

@Component({
    selector: 'fd-recipe-review',
    imports: [TranslatePipe, LocalizedNumberPipe, FdUiCardComponent, FdUiButtonComponent],
    templateUrl: './recipe-review.html',
    styleUrl: './recipe-review.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeReviewComponent {
    public readonly recipe = input.required<RecipeFormValues>();
    public readonly editSection = output<string>();
    protected readonly locale = injectCurrentLanguage();
    protected readonly photos = injectImagePreviews(
        computed(() => {
            const cover = this.recipe().imageUrl;
            return cover === null ? [] : [{ ...cover, requiresOwner: true }];
        }),
    ).urls;
    protected readonly ingredients = computed(() =>
        this.recipe().steps.flatMap(step =>
            step.ingredients.map(item => ({
                item,
                unit:
                    item.nestedRecipeId !== null
                        ? 'RECIPE_MANAGE.STEP_SERVINGS_UNIT'
                        : item.food !== null
                          ? `PRODUCT_AMOUNT_UNITS_SHORT.${item.food.baseUnit}`
                          : '',
            })),
        ),
    );
    protected readonly instructions = computed(() => this.recipe().steps.filter(step => step.description.trim().length > 0));
}
