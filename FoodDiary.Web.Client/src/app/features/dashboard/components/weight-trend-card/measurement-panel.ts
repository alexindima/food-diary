import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, resource, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { FdUiButtonComponent, FdUiCardHeaderDirective, FdUiCardTitleDirective, FdUiFormErrorComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { formatMeasurementDateLabel, measurementDateInputValue } from '../../../../shared/lib/measurement-date.utils';
import { DashboardMeasurementFacade, type DashboardMeasurementKind } from '../../lib/dashboard-measurement.facade';
import { MeasurementEntryComponent } from './measurement-entry';

@Component({
    selector: 'fd-measurement-panel',
    imports: [
        FdUiCardHeaderDirective,
        FdUiCardTitleDirective,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiFormErrorComponent,
        MeasurementEntryComponent,
    ],
    templateUrl: './measurement-panel.html',
    styleUrl: './measurement-panel.scss',
    providers: [DashboardMeasurementFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(keydown.escape)': 'close()' },
})
export class MeasurementPanelComponent {
    private readonly facade = inject(DashboardMeasurementFacade);
    private readonly locale = injectCurrentLanguage();
    public readonly day = input.required<string>();
    public readonly kind = input.required<DashboardMeasurementKind>();
    public readonly unit = input.required<string>();
    public readonly hasEntry = input.required<boolean>();
    public readonly initial = input.required<number | null>();
    public readonly dismiss = output();

    protected readonly saving = signal(false);
    protected readonly saveError = signal<string | null>(null);
    private readonly needsOriginal = linkedSignal(() => this.hasEntry());
    protected readonly measurement = resource({
        params: () => (this.needsOriginal() ? { kind: this.kind(), day: this.day() } : undefined),
        loader: async ({ params }) => {
            const entries = await this.facade.historyAsync(params.kind, params.day);
            return entries.find(entry => measurementDateInputValue(entry.date) === params.day) ?? null;
        },
    });
    protected readonly titleKey = computed(() => (this.kind() === 'weight' ? 'WEIGHT_TREND_CARD.WEIGHT' : 'WEIGHT_TREND_CARD.WAIST'));
    protected readonly original = computed(() => (this.measurement.hasValue() ? this.measurement.value() : null));
    protected readonly dateLabel = computed(() => formatMeasurementDateLabel(this.day(), this.locale()));
    protected readonly missing = computed(() => this.needsOriginal() && this.original() === null);
    protected readonly conflict = computed(() => this.saveError() === 'WEIGHT_TREND_CARD.CONFLICT');

    protected close(): void {
        if (!this.saving()) {
            this.dismiss.emit();
        }
    }

    protected reload(): void {
        this.saveError.set(null);
        if (this.needsOriginal()) {
            this.measurement.reload();
        } else {
            // A concurrent entry can turn the first save into an edit.
            this.needsOriginal.set(true);
        }
    }

    protected async saveAsync(value: number): Promise<void> {
        if (this.saving() || this.conflict() || this.missing() || this.measurement.isLoading() || this.measurement.error() !== undefined) {
            return;
        }
        this.saving.set(true);
        this.saveError.set(null);
        try {
            await this.facade.saveAsync(this.kind(), this.day(), value, this.original());
            this.dismiss.emit();
        } catch (error: unknown) {
            const stale =
                error instanceof HttpErrorResponse &&
                [HTTP_STATUS.NotFound, HTTP_STATUS.Conflict, HTTP_STATUS.PreconditionFailed].includes(error.status);
            this.saveError.set(stale ? 'WEIGHT_TREND_CARD.CONFLICT' : 'WEIGHT_TREND_CARD.SAVE_ERROR');
        } finally {
            this.saving.set(false);
        }
    }
}
