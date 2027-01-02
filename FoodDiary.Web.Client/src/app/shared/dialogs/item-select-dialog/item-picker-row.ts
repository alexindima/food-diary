import { afterNextRender, ChangeDetectionStrategy, Component, computed, ElementRef, inject, Injector, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { createImageFailureState } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';

import { injectCurrentLanguage } from '../../i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../i18n/localized-number.pipe';
import { resolveProductImageUrl } from '../../lib/product-image.util';
import { normalizeProductType } from '../../lib/product-type.utils';
import { resolveRecipeImageUrl } from '../../lib/recipe-image.util';
import { ProductType } from '../../models/product.data';
import { ItemPickerNutritionComponent } from './item-picker-nutrition';
import type { ItemPickerEntry } from './item-select-dialog-lib/item-picker-search.service';
import { ItemPickerSelection, pickerNutrition, portionStep } from './item-select-dialog-lib/item-picker-selection';

@Component({
    selector: 'fd-item-picker-row',
    imports: [TranslatePipe, LocalizedNumberPipe, FdUiButtonComponent, FdUiInputComponent, FdUiIconComponent, ItemPickerNutritionComponent],
    templateUrl: './item-picker-row.html',
    styleUrl: './item-picker-row.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ItemPickerRowComponent {
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);
    protected readonly selection = inject(ItemPickerSelection);
    public readonly entry = input.required<ItemPickerEntry>();
    protected readonly language = injectCurrentLanguage();
    protected readonly selected = computed(() => this.selection.byKey().get(this.entry().key));
    protected readonly amount = computed(() => this.selected()?.amount ?? null);
    protected readonly expanded = computed(
        () => this.selection.expanded() === this.entry().key && this.selection.options().hideAmount !== true,
    );
    protected readonly reason = computed(() => this.selection.blocked(this.entry()));
    protected readonly current = computed(() => this.selected()?.entry ?? this.entry());
    protected readonly image = computed(() => {
        const entry = this.current();
        if (entry.type === 'Recipe') {
            return resolveRecipeImageUrl(entry.recipe.imageUrl);
        }
        return resolveProductImageUrl(entry.product.imageUrl, normalizeProductType(entry.product.productType) ?? ProductType.Unknown);
    });
    protected readonly failures = createImageFailureState(() => [this.image()]);
    protected readonly preview = computed(() => {
        const url = this.image();
        return url !== undefined && !this.failures.unavailable().has(url) ? url : null;
    });
    protected readonly data = computed(() => {
        const entry = this.current();
        const product = entry.type === 'Product' ? entry.product : null;
        const food = entry.type === 'Recipe' ? entry.recipe : entry.product;
        return {
            name: food.name,
            favorite: food.isFavorite === true,
            brand: product?.brand?.trim(),
            isRecipe: product === null,
            unit: product === null ? 'MEAL_PICKER.SERVING' : `PRODUCT_AMOUNT_UNITS_SHORT.${product.baseUnit}`,
            base: product?.baseAmount ?? 1,
            calories: pickerNutrition(entry, product?.baseAmount ?? 1).calories,
        };
    });
    protected readonly values = computed(() => pickerNutrition(this.current(), this.amount()));
    protected readonly action = computed(() => (this.selected() !== undefined ? 'MEAL_PICKER.REMOVE' : 'MEAL_PICKER.PICK'));
    protected readonly whole = computed(() => this.entry().type === 'Recipe' && this.selection.options().plan === true);
    protected readonly step = computed(() => portionStep(this.entry(), this.whole()));
    protected readonly invalid = computed(() => {
        const portion = this.selected();
        return portion !== undefined && this.selection.validated(portion) === null;
    });

    protected select(toggle = false): void {
        this.selection.select(this.entry(), toggle);
        if (this.expanded()) {
            afterNextRender(
                () => {
                    this.host.nativeElement.scrollIntoView({ block: 'nearest' });
                },
                { injector: this.injector },
            );
        }
    }
}
