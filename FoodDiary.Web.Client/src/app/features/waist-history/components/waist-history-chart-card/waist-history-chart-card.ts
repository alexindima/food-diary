import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardComponent,
    FdUiEmptyStateComponent,
    FdUiLineChartComponent,
    type FdUiLineChartReferenceLine,
} from 'fd-ui-kit';

import { CalendarDatePipe } from '../../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { MeasurementUnitPipe, MeasurementValuePipe } from '../../../../shared/measurements/measurement-display.pipe';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import { optionalCalendarDate } from '../../../../shared/models/semantics/date-value';
import type { WaistHistoryChartPoint } from '../../lib/waist-history-chart.mapper';

@Component({
    selector: 'fd-waist-history-chart-card',
    imports: [
        FdUiCardComponent,
        FdUiLineChartComponent,
        FdUiButtonComponent,
        FdUiEmptyStateComponent,
        MeasurementUnitPipe,
        MeasurementValuePipe,
        LocalizedNumberPipe,
        CalendarDatePipe,
        TranslatePipe,
    ],
    templateUrl: './waist-history-chart-card.html',
    styleUrl: '../../pages/waist-history-page/waist-history-page.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WaistHistoryChartCardComponent {
    protected readonly measurements = inject(MeasurementSystemService);

    protected readonly locale = injectCurrentLanguage();
    public readonly latestValue = input<number | null>(null);
    public readonly latestDate = input<string | null>(null);
    protected readonly latestCalendarDate = computed(() => optionalCalendarDate(this.latestDate()));
    public readonly addEntry = output();
    public readonly showLatest = output();
    public readonly isLoading = input.required<boolean>();
    public readonly hasError = input(false);
    public readonly chartPoints = input.required<readonly WaistHistoryChartPoint[]>();
    public readonly desiredWaistCm = input.required<number | null>();
    public readonly goalLabel = input.required<string>();
    protected readonly displayChartPoints = computed(() =>
        this.chartPoints().map(point => ({
            ...point,
            value: point.value === null ? null : this.measurements.displayLength(point.value),
        })),
    );
    protected readonly hasPoints = computed(() => this.displayChartPoints().some(point => point.value !== null));
    protected readonly referenceLines = computed<readonly FdUiLineChartReferenceLine[]>(() => {
        const desiredWaistCm = this.desiredWaistCm();
        return desiredWaistCm === null ? [] : [{ value: this.measurements.displayLength(desiredWaistCm), label: this.goalLabel() }];
    });
}
