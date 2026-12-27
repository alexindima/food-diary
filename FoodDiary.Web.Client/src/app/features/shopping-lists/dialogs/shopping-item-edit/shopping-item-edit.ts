import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, type Signal } from '@angular/core';
import { disabled, form, FormField, maxLength, validate } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiDialogComponent, FdUiInputComponent, FdUiSelectComponent } from 'fd-ui-kit';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';

import type { ShoppingListItemSource } from '../../../../shared/models/shopping-list.data';
import type { ShoppingListDraftItem } from '../../lib/shopping-list.facade';
import { isShoppingListAmountValid } from '../../lib/shopping-list-amount.validation';
import { SHOPPING_ITEM_CATEGORY_LIMIT, SHOPPING_ITEM_NAME_LIMIT, SHOPPING_ITEM_NOTE_LIMIT } from '../../lib/shopping-list-input.constants';
import {
    buildShoppingListUnitOptions,
    formatShoppingAmount,
    normalizeShoppingListUnit,
    shoppingListCategoryLabel,
} from '../../lib/shopping-list-item.mapper';

export type ShoppingItemEditData = {
    initial: ShoppingListDraftItem;
    productId: string | null;
    sources?: readonly ShoppingListItemSource[];
    saveBlocked: Signal<boolean>;
};

@Component({
    selector: 'fd-shopping-item-edit',
    imports: [
        TranslatePipe,
        FormField,
        FdUiFormDirective,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiInputComponent,
        FdUiSelectComponent,
        FdUiButtonComponent,
    ],
    templateUrl: './shopping-item-edit.html',
    styleUrl: './shopping-item-edit.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShoppingItemEditComponent {
    private readonly data = inject<ShoppingItemEditData>(FD_UI_DIALOG_DATA);
    private readonly ref = inject(FdUiDialogRef<ShoppingItemEditComponent, ShoppingListDraftItem>);
    private readonly translate = inject(TranslateService);
    protected readonly isProductLinked = Boolean(this.data.productId);
    protected readonly saveBlocked = this.data.saveBlocked;
    protected readonly sources = computed(() => {
        const language = this.translate.currentLang();
        return (this.data.sources ?? []).map(source => {
            const day = (source.dayNumber ?? 0) > 0 ? this.translate.instant('MEAL_PLANS.DAY', { number: source.dayNumber }) : '';
            const mealType = source.mealType?.trim().toUpperCase() ?? '';
            const mealKey = `MEAL_PLANS.MEAL_TYPE.${mealType}`;
            const meal = mealType.length > 0 ? this.translate.instant(mealKey) : '';
            return {
                id: source.id,
                label: source.label,
                context: [day, meal === mealKey ? '' : meal].filter(Boolean).join(' · '),
                quantity: formatShoppingAmount(source.amount, source.unit, key => this.translate.instant(key), language),
            };
        });
    });
    private readonly originalCategoryLabel = computed(() => {
        this.translate.currentLang();
        return shoppingListCategoryLabel(this.data.initial.category, this.data.productId, key => this.translate.instant(key));
    });
    protected readonly draft = linkedSignal<string, ShoppingListDraftItem & { category: string; note: string }>({
        source: this.originalCategoryLabel,
        computation: (category, previous) => {
            if (previous !== undefined) {
                return previous.value.category === previous.source ? { ...previous.value, category } : previous.value;
            }
            return {
                ...this.data.initial,
                unit: normalizeShoppingListUnit(this.data.initial.unit),
                category,
                note: this.data.initial.note ?? '',
            };
        },
    });
    protected readonly fields = form(this.draft, path => {
        validate(path.name, ({ value }) => (value().trim().length === 0 ? { kind: 'required' } : undefined));
        maxLength(path.name, SHOPPING_ITEM_NAME_LIMIT);
        maxLength(path.category, SHOPPING_ITEM_CATEGORY_LIMIT);
        maxLength(path.note, SHOPPING_ITEM_NOTE_LIMIT);
        disabled(path.unit, { when: () => this.isProductLinked });
        validate(path.amount, ({ value }) =>
            isShoppingListAmountValid(value())
                ? undefined
                : { kind: 'amount', message: this.translate.instant('SHOPPING_LIST.AMOUNT_ERROR') },
        );
    });
    protected readonly units = computed(() => {
        this.translate.currentLang();
        return buildShoppingListUnitOptions(key => this.translate.instant(key));
    });
    protected readonly valid = computed(() => {
        return !this.saveBlocked() && this.draft().name.trim().length > 0 && !this.fields().invalid();
    });
    protected close(): void {
        this.ref.close();
    }
    protected save(event: Event): void {
        event.preventDefault();
        if (this.valid()) {
            const draft = this.draft();
            this.ref.close({
                ...draft,
                category: draft.category === this.originalCategoryLabel() ? this.data.initial.category : draft.category,
            });
        }
    }
}
