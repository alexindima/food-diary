import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    type ElementRef,
    inject,
    input,
    linkedSignal,
    output,
    viewChild,
} from '@angular/core';
import { disabled, form, FormField, validate } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiFormDirective, FdUiFormErrorComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { parseDecimalInput } from '../../../../shared/lib/number.utils';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import { DASHBOARD_MEASUREMENT_LIMITS, type DashboardMeasurementKind } from '../../lib/dashboard-measurement.facade';
import { measurementValue } from './weight-trend-card.config';

const STEP = 0.1;

function parseMeasurement(text: string, digits: number): number | null {
    const cleaned = text.trim();
    const parts = cleaned.split(/[.,]/u);
    if (parts.length > 2 || parts.some(part => !/^\d+$/u.test(part)) || (parts[1]?.length ?? 0) > digits) {
        return null;
    }
    return parseDecimalInput(cleaned);
}

@Component({
    selector: 'fd-measurement-entry',
    imports: [FormField, TranslatePipe, FdUiFormDirective, FdUiButtonComponent, FdUiFormErrorComponent],
    templateUrl: './measurement-entry.html',
    styleUrl: './measurement-entry.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MeasurementEntryComponent {
    private readonly units = inject(MeasurementSystemService);
    private readonly locale = injectCurrentLanguage();
    private readonly inputElement = viewChild.required<ElementRef<HTMLInputElement>>('amountInput');
    public readonly kind = input.required<DashboardMeasurementKind>();
    public readonly unit = input.required<string>();
    public readonly label = input.required<string>();
    public readonly initial = input.required<number | null>();
    public readonly editing = input.required<boolean>();
    public readonly saving = input.required<boolean>();
    public readonly conflict = input.required<boolean>();
    public readonly saveError = input<string | null>(null);
    public readonly save = output<number>();

    private readonly limits = computed(() => DASHBOARD_MEASUREMENT_LIMITS[this.kind()]);
    private readonly formatter = computed(
        () => new Intl.NumberFormat(this.locale(), { maximumFractionDigits: this.limits().digits, useGrouping: false }),
    );
    private readonly initialDisplay = computed(() => {
        const value = this.initial();
        return value === null ? null : this.display(value);
    });
    private readonly draft = linkedSignal(() => {
        const value = this.initialDisplay();
        return { amount: value === null ? '' : this.formatter().format(value) };
    });
    protected readonly disabled = computed(() => this.saving() || this.conflict());
    protected readonly form = form(this.draft, path => {
        disabled(path.amount, { when: () => this.disabled() });
        validate(path.amount, ({ value }) => (this.canonical(value()) === null ? { kind: 'measurement' } : undefined));
    });
    protected readonly showError = computed(() => {
        const field = this.form.amount();
        return field.invalid() && (field.dirty() || field.touched());
    });
    protected readonly range = computed(() => {
        const { min, max } = this.limits();
        return { min: this.formatter().format(this.display(min)), max: this.formatter().format(this.display(max)), unit: this.unit() };
    });

    public constructor() {
        afterNextRender(() => {
            this.inputElement().nativeElement.focus({ preventScroll: true });
        });
    }

    protected step(direction: 1 | -1): void {
        if (this.disabled()) {
            return;
        }
        const { min, max } = this.limits();
        const current = parseMeasurement(this.form.amount().value(), this.limits().digits) ?? this.initialDisplay() ?? 0;
        const next = Math.max(this.display(min), Math.min(this.display(max), current + direction * STEP));
        this.draft.set({ amount: this.formatter().format(next) });
    }

    protected submit(event: Event): void {
        event.preventDefault();
        this.form.amount().markAsTouched();
        const value = this.canonical(this.form.amount().value());
        if (value !== null && !this.disabled()) {
            this.save.emit(value);
        }
    }

    private display(value: number): number {
        return measurementValue(this.units, this.kind(), value, this.limits().digits);
    }

    private canonical(text: string): number | null {
        const { min, max, digits } = this.limits();
        const value = parseMeasurement(text, digits);
        if (value === null) {
            return null;
        }
        // Preserve the stored metric value on an unchanged edit, even when the display unit rounds it.
        if (value === this.initialDisplay()) {
            return this.initial();
        }
        if (value === this.display(min)) {
            return min;
        }
        if (value === this.display(max)) {
            return max;
        }
        const result = this.kind() === 'weight' ? this.units.canonicalWeight(value) : this.units.canonicalLength(value);
        return result >= min && result <= max ? result : null;
    }
}
