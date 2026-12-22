import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, resource, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { FdUiButtonComponent, FdUiFormErrorComponent, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { formatMeasurementDateLabel, measurementDateInputValue } from '../../../../shared/lib/measurement-date.utils';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import {
    type DashboardMeasurement,
    DashboardMeasurementFacade,
    type DashboardMeasurementKind,
} from '../../lib/dashboard-measurement.facade';
import { MeasurementEntryComponent } from './measurement-entry';
import { measurementValue } from './weight-trend-card.config';

export type MeasurementPanelMode = 'history' | 'entry';

@Component({
    selector: 'fd-measurement-panel',
    imports: [
        RouterLink,
        TranslatePipe,
        LocalizedNumberPipe,
        FdUiButtonComponent,
        FdUiIconComponent,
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
    private readonly units = inject(MeasurementSystemService);
    protected readonly locale = injectCurrentLanguage();
    public readonly day = input.required<string>();
    public readonly kind = input.required<DashboardMeasurementKind>();
    public readonly unit = input.required<string>();
    public readonly mode = input.required<MeasurementPanelMode>();
    public readonly hasEntry = input.required<boolean>();
    public readonly route = input.required<string>();
    public readonly initial = input.required<number | null>();
    public readonly dismiss = output();

    protected readonly saving = signal(false);
    protected readonly saveError = signal<string | null>(null);
    protected readonly showHistory = linkedSignal(() => this.mode() === 'history');
    private readonly selected = signal<DashboardMeasurement | null>(null);
    protected readonly history = resource({
        params: () => (this.showHistory() || this.hasEntry() ? { kind: this.kind(), day: this.day() } : undefined),
        loader: async ({ params }) => this.facade.historyAsync(params.kind, params.day),
    });
    protected readonly titleKey = computed(() => (this.kind() === 'weight' ? 'WEIGHT_TREND_CARD.WEIGHT' : 'WEIGHT_TREND_CARD.WAIST'));
    protected readonly rows = computed(() => {
        const locale = this.locale();
        return this.history.hasValue()
            ? this.history.value().map(entry => ({
                  entry,
                  dateLabel: formatMeasurementDateLabel(entry.date, locale),
                  value: measurementValue(this.units, this.kind(), entry.value, 2),
              }))
            : [];
    });
    protected readonly original = computed(
        () => this.selected() ?? this.rows().find(row => measurementDateInputValue(row.entry.date) === this.day())?.entry ?? null,
    );
    protected readonly editingDate = computed(() => this.original()?.date ?? this.day());
    protected readonly dateLabel = computed(() => formatMeasurementDateLabel(this.editingDate(), this.locale()));
    protected readonly inHistory = computed(() => this.showHistory() && this.selected() === null);
    protected readonly missing = computed(() => !this.inHistory() && this.hasEntry() && this.original() === null);
    protected readonly conflict = computed(() => this.saveError() === 'WEIGHT_TREND_CARD.CONFLICT');

    protected edit(entry: DashboardMeasurement): void {
        this.selected.set(entry);
        this.saveError.set(null);
    }

    protected close(): void {
        if (this.saving()) {
            return;
        }
        if (this.selected() !== null) {
            this.selected.set(null);
            this.saveError.set(null);
        } else {
            this.dismiss.emit();
        }
    }

    protected reload(): void {
        this.saveError.set(null);
        this.selected.set(null);
        this.showHistory.set(true);
        this.history.reload();
    }

    protected async saveAsync(value: number): Promise<void> {
        if (
            this.saving() ||
            this.conflict() ||
            this.missing() ||
            this.inHistory() ||
            this.history.isLoading() ||
            this.history.error() !== undefined
        ) {
            return;
        }
        this.saving.set(true);
        this.saveError.set(null);
        try {
            await this.facade.saveAsync(this.kind(), this.editingDate(), value, this.original());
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
