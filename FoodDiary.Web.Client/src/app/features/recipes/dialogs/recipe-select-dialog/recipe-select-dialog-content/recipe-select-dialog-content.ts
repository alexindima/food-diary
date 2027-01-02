import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiLoaderComponent } from 'fd-ui-kit/loader/fd-ui-loader';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { readRecipeCalories } from '../../../../../shared/lib/recipe-nutrition-display.utils';
import type { Recipe } from '../../../../../shared/models/recipe.data';
import { recipeCategoryKey } from '../../../../../shared/models/recipe-category';
import { resolveServingsUnitKey } from '../../../lib/recipe-servings.utils';
import type { RecipeSelectItemViewModel } from '../recipe-select-dialog-lib/recipe-select-dialog.types';

@Component({
    selector: 'fd-recipe-select-dialog-content',
    imports: [FdUiCardSurfaceDirective, TranslatePipe, FdUiIconComponent, FdUiLoaderComponent],
    templateUrl: './recipe-select-dialog-content.html',
    styleUrl: '../recipe-select-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeSelectDialogContentComponent {
    private readonly language = injectCurrentLanguage();

    public readonly isLoading = input.required<boolean>();
    public readonly items = input.required<readonly RecipeSelectItemViewModel[]>();

    protected readonly rows = computed(() =>
        this.items().map(item => ({
            ...item,
            calories: readRecipeCalories(item.recipe),
            categoryKey: recipeCategoryKey(item.recipe.category),
            servingsUnitKey: resolveServingsUnitKey(item.recipe.servings, this.language()),
        })),
    );

    public readonly recipeSelected = output<Recipe>();
}
