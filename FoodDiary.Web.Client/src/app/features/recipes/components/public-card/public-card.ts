import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiHintDirective, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { recipeCategoryKey } from '../../../../shared/models/recipe-category';
import type { PublicRecipe } from '../../models/public-recipe.data';

@Component({
    selector: 'fd-public-recipe-card',
    imports: [DecimalPipe, RouterLink, TranslatePipe, FdUiButtonComponent, FdUiHintDirective, FdUiIconComponent],
    templateUrl: './public-card.html',
    styleUrl: './public-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicRecipeCardComponent {
    protected readonly locale = injectCurrentLanguage();

    protected readonly categoryKey = computed(() => recipeCategoryKey(this.recipe().category));
    public readonly recipe = input.required<PublicRecipe>();
    public readonly priority = input(false);
    public readonly saved = input(false);
    public readonly busy = input(false);
    public readonly favoriteRequested = output();
    protected readonly imageState = linkedSignal({
        source: () => this.recipe().imageUrl,
        computation: (): 'loading' | 'loaded' | 'error' => 'loading',
    });
    protected readonly calories = computed(() => {
        const recipe = this.recipe();
        return recipe.totalCalories === null ? null : recipe.totalCalories / Math.max(1, recipe.servings);
    });
}
