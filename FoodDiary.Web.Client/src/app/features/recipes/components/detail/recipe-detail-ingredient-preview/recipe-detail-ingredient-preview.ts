import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCheckboxComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { CapitalizeFirstLetterPipe } from '../../../../../shared/ui/capitalize-first-letter.pipe';
import type { IngredientPreviewItem } from '../recipe-detail-lib/recipe-detail.types';

const DEFAULT_MAX_SERVINGS = 50;

@Component({
    selector: 'fd-recipe-detail-ingredient-preview',
    imports: [TranslatePipe, CapitalizeFirstLetterPipe, LocalizedNumberPipe, FdUiButtonComponent, FdUiCheckboxComponent],
    templateUrl: './recipe-detail-ingredient-preview.html',
    styleUrl: './recipe-detail-ingredient-preview.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeDetailIngredientPreviewComponent {
    protected readonly language = injectCurrentLanguage();
    public readonly ingredients = input.required<readonly IngredientPreviewItem[]>();
    public readonly servings = model(1);
    public readonly originalServings = input(1);
    public readonly busy = input(false);
    public readonly atHome = model<ReadonlySet<number>>(new Set());
    protected readonly maxServings = computed(() => Math.max(DEFAULT_MAX_SERVINGS, this.originalServings()));
    protected readonly hasUnscaledAmount = computed(
        () =>
            this.servings() !== this.originalServings() &&
            this.ingredients().some(i => typeof i.amount === 'string' && i.amount.length > 0),
    );
    protected readonly rows = computed(() =>
        this.ingredients().map((ingredient, index) => ({ ...ingredient, index, checked: this.atHome().has(index) })),
    );

    protected changeServings(delta: number): void {
        this.servings.update(value => Math.min(this.maxServings(), Math.max(1, value + delta)));
    }

    protected mark(index: number, checked: boolean): void {
        const next = new Set(this.atHome());
        if (checked) {
            next.add(index);
        } else {
            next.delete(index);
        }
        this.atHome.set(next);
    }
}
