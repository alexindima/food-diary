import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { form, FormField, validate } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiInputComponent } from 'fd-ui-kit';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { EMPTY, type Observable } from 'rxjs';

import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../shared/i18n/localized-number.pipe';
import { roundNutrient } from '../../../shared/lib/nutrition-form.utils';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../shared/models/semantics/meal-quantity';
import { MealPlanDiaryFacade, type MealPlanProductDiaryEntry } from '../lib/meal-plan-diary.facade';
import { buildMealNutritionItems } from '../lib/meal-plan-view.mapper';
import type { MenuProduct } from '../lib/plan-calendar';
import { type PlanEntryContext, PlanEntryFrameComponent } from './plan-entry-frame';

export type PlanProductEntryDialogData = PlanEntryContext & { product: MenuProduct };

@Component({
    selector: 'fd-plan-product-entry-dialog',
    imports: [TranslatePipe, FormField, FdUiInputComponent, LocalizedNumberPipe, PlanEntryFrameComponent],
    templateUrl: './plan-product-entry-dialog.html',
    styleUrl: './plan-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlanProductEntryDialogComponent {
    private readonly data = inject<PlanProductEntryDialogData>(FD_UI_DIALOG_DATA);
    private readonly diary = inject(MealPlanDiaryFacade);
    protected readonly language = injectCurrentLanguage();
    protected readonly product = this.data.product;
    // A logged amount, its unit and its nutrition all belong to the same diary snapshot.
    private readonly basis = this.product.entry ?? this.product;
    protected readonly unitKey = `GENERAL.UNITS.${this.basis.unit}`;
    protected readonly max = MAXIMUM_CONSUMED_QUANTITY;
    private readonly amount = signal<number | null>(this.basis.amount);
    protected readonly amountField = form(this.amount, path => {
        validate(path, ({ value }) => {
            const amount = value();
            return amount !== null && Number.isFinite(amount) && amount > 0 && amount <= this.max ? undefined : { kind: 'amount' };
        });
    });
    protected readonly validAmount = computed(() => (this.amountField().valid() ? this.amount() : null));
    protected readonly nutrition = computed(() => {
        const amount = this.validAmount();
        const base = this.basis.baseAmount;
        if (amount === null || base === undefined || base <= 0 || !Number.isFinite(base)) {
            return [];
        }
        return buildMealNutritionItems({
            calories: this.basis.caloriesPerBase,
            proteins: this.basis.proteinsPerBase,
            fats: this.basis.fatsPerBase,
            carbs: this.basis.carbsPerBase,
        }).map(item => ({ ...item, value: roundNutrient(item.value * (amount / base)) }));
    });

    protected readonly save = (): Observable<MealPlanProductDiaryEntry> => {
        const amount = this.validAmount();
        return amount === null ? EMPTY : this.diary.saveProduct(this.product, this.data.date, amount, this.product.entry);
    };
}
