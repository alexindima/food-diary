import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { FavoriteFoodsFacade } from '../../lib/favorites/favorite-foods.facade';
import { portionEditor, type PortionRow } from '../../lib/favorites/favorite-portions';

const DISPLAY_PRECISION = 6;

@Component({
    selector: 'fd-favorite-quantity',
    imports: [TranslatePipe, LocalizedNumberPipe, FdUiIconComponent, FdUiInputComponent],
    templateUrl: './favorite-quantity.html',
    styleUrl: './favorite-foods-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FavoriteQuantityComponent {
    protected readonly vm = inject(FavoriteFoodsFacade);
    protected readonly language = injectCurrentLanguage();

    public readonly portion = input.required<PortionRow>();
    protected readonly grams = signal(false);
    protected readonly controls = computed(() => portionEditor(this.portion(), this.grams()));
    // Limit the displayed decimals without rounding the serving stored in the draft.
    protected readonly displayAmount = computed(() => {
        const value = this.portion().amount * this.controls().ratio;
        if (value === 0 || !Number.isFinite(value)) {
            return null;
        }
        const rounded = Number(value.toFixed(DISPLAY_PRECISION));
        return rounded === 0 ? value : rounded;
    });
    protected readonly ingredients = computed(() => {
        const { food } = this.portion();
        return 'recipeId' in food ? food.ingredientNames?.join(', ') : food.brand;
    });
    protected amount(row: PortionRow, value: string | number | null): void {
        const ratio = portionEditor(row, this.grams()).ratio;
        const amount = Number(String(value ?? '').replace(',', '.')) / ratio;
        this.vm.change(row.food, { amount, selected: true });
    }
}
