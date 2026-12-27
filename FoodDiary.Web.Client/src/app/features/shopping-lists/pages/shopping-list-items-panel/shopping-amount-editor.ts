import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output, viewChild } from '@angular/core';
import { form, FormField, validate } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiFocusWhenDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';

import { MeasurementUnit } from '../../../../shared/models/product.data';
import { isShoppingListAmountValid } from '../../lib/shopping-list-amount.validation';
import { normalizeShoppingListUnit, SHOPPING_AMOUNT_FRACTION_DIGITS } from '../../lib/shopping-list-item.mapper';

const LARGE_STEP = 50;
const SMALL_STEP = 10;
const FRACTION_STEP = 0.1;

@Component({
    selector: 'fd-shopping-amount-editor',
    imports: [FdUiButtonComponent, FdUiFocusWhenDirective, FdUiFormDirective, FdUiInputComponent, FormField, TranslatePipe],
    templateUrl: './shopping-amount-editor.html',
    styleUrl: './shopping-amount-editor.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(keydown.escape)': 'cancelEdit.emit()' },
})
export class ShoppingAmountEditorComponent {
    public readonly amount = input<number | null>(null);
    public readonly unit = input<string | null>(null);
    public readonly unitLabel = input<string>();
    public readonly saveAmount = output<number | null>();
    public readonly cancelEdit = output();

    private readonly draft = linkedSignal(() => ({ amount: this.amount() }));
    private readonly amountInput = viewChild.required(FdUiInputComponent);
    protected readonly fields = form(this.draft, path => {
        validate(path.amount, ({ value }) => (isShoppingListAmountValid(value()) ? undefined : { kind: 'amount' }));
    });
    // eslint-disable-next-line local/prefer-protected-template-members -- The parent reads the valid amount via viewChild before switching rows.
    public readonly draftAmount = computed(() => (this.fields().valid() ? this.draft().amount : undefined));
    private readonly step = computed(() => {
        const unit = normalizeShoppingListUnit(this.unit());
        const initial = this.amount() ?? 0;
        if ((unit === MeasurementUnit.G || unit === MeasurementUnit.ML) && initial > SMALL_STEP) {
            return initial >= LARGE_STEP ? LARGE_STEP : SMALL_STEP;
        }
        return Number.isInteger(initial) ? 1 : FRACTION_STEP;
    });
    protected readonly previous = computed(() => this.adjacentAmount(-1));
    protected readonly next = computed(() => this.adjacentAmount(1));

    // eslint-disable-next-line local/prefer-protected-template-members -- The panel restores focus when validation blocks navigation.
    public focus(): void {
        this.amountInput().focus();
    }

    protected adjust(value: number | null): void {
        if (value !== null) {
            this.fields.amount().value.set(value);
        }
    }

    protected confirm(event: SubmitEvent): void {
        event.preventDefault();
        const amount = this.draftAmount();
        if (amount !== undefined) {
            this.saveAmount.emit(amount);
        }
    }

    private adjacentAmount(direction: 1 | -1): number | null {
        const current = this.draft().amount ?? 0;
        const next = current + direction * this.step();
        // Round only the floating point noise introduced by adding a fractional step.
        const [base, exponent] = current.toString().split('e');
        const places = Math.max(1, (base?.split('.')[1]?.length ?? 0) - Number(exponent ?? 0));
        const amount = Number(next.toFixed(Math.min(places, SHOPPING_AMOUNT_FRACTION_DIGITS)));
        return isShoppingListAmountValid(amount) ? amount : null;
    }
}
