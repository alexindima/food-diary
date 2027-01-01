import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    type ElementRef,
    input,
    linkedSignal,
    output,
    viewChild,
} from '@angular/core';
import { disabled, form, FormField, validate } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardHeaderDirective, FdUiCardTitleDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';

import {
    HYDRATION_CARD_ADD_AMOUNTS_ML,
    HYDRATION_DEFAULT_AMOUNT_ML,
    HYDRATION_MAX_AMOUNT_ML,
    isHydrationAmount,
} from '../hydration-card.config';

function parseAmount(text: string): number | null {
    const value = /^\d+$/u.test(text) ? Number(text) : null;
    return isHydrationAmount(value) ? value : null;
}

@Component({
    selector: 'fd-hydration-portion',
    imports: [
        FdUiCardHeaderDirective,
        FdUiCardTitleDirective,
        FdUiButtonComponent,
        FdUiFormDirective,
        FdUiFormErrorComponent,
        FormField,
        TranslatePipe,
    ],
    templateUrl: './hydration-portion.html',
    styleUrl: './hydration-portion.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HydrationPortionComponent {
    public readonly initialAmount = input<number>(HYDRATION_DEFAULT_AMOUNT_ML);
    public readonly isLoading = input(false);
    public readonly dismiss = output();
    public readonly submitAmount = output<number>();

    private readonly amountInput = viewChild.required<ElementRef<HTMLInputElement>>('amountInput');
    private readonly draft = linkedSignal(() => ({ amount: String(this.initialAmount()) }));
    protected readonly presets = HYDRATION_CARD_ADD_AMOUNTS_ML;
    protected readonly limit = { max: HYDRATION_MAX_AMOUNT_ML };
    protected readonly form = form(this.draft, path => {
        disabled(path.amount, { when: () => this.isLoading() });
        validate(path.amount, ({ value }) => (parseAmount(value()) === null ? { kind: 'portion' } : undefined));
    });
    protected readonly amount = computed(() => parseAmount(this.draft().amount));
    protected readonly showError = computed(() => {
        const field = this.form.amount();
        return field.invalid() && (field.dirty() || field.touched());
    });

    public constructor() {
        afterNextRender(() => {
            this.amountInput().nativeElement.focus({ preventScroll: true });
        });
    }

    protected choosePreset(amount: number): void {
        this.draft.set({ amount: String(amount) });
    }

    protected submit(event: Event): void {
        event.preventDefault();
        const amount = this.amount();
        if (amount !== null && !this.isLoading()) {
            this.submitAmount.emit(amount);
        }
    }
}
