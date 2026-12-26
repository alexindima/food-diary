import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiCalendarComponent, type FdUiCalendarMarker } from 'fd-ui-kit';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';

import { resolveCyclePredictionRange } from '../../../../shared/lib/cycle-calendar.utils';
import { formatDateInputValue } from '../../../../shared/lib/local-date.utils';
import type { CycleResponse } from '../../../../shared/models/cycle.data';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import { toCycleDateKey } from '../../lib/cycle-tracking.mapper';
import { buildCycleCalendarEntries } from '../cycle-tracking-page-lib/cycle-tracking-page.mapper';

const DAY_MILLISECONDS = 86_400_000;
type MarkerRange = {
    start: string;
    end: string;
    tone: FdUiCalendarMarker['tone'];
    labelKey: string;
};

@Component({
    selector: 'fd-cycle-calendar-card',
    imports: [TranslatePipe, FdUiCardComponent, FdUiCalendarComponent],
    templateUrl: './cycle-calendar-card.html',
    styleUrl: './cycle-calendar-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleCalendarCardComponent {
    private readonly translateService = inject(TranslateService);
    private readonly deviceDay = inject(CurrentLocalDayService).today;
    public readonly profileDay = input<Date>();
    protected readonly today = computed(() => this.profileDay() ?? this.deviceDay());

    public readonly cycle = input.required<CycleResponse>();
    public readonly locale = input.required<string>();
    public readonly selectedDate = input<Date | null>(null);
    public readonly pending = input(false);
    protected readonly currentDate = computed(() => this.selectedDate() ?? this.today());
    public readonly dateSelected = output<string>();
    protected readonly markers = computed<readonly FdUiCalendarMarker[]>(() => {
        this.locale();
        return this.buildMarkers();
    });

    protected selectDate(date: Date): void {
        const key = formatDateInputValue(date);
        if (key <= formatDateInputValue(this.today())) {
            this.dateSelected.emit(key);
        }
    }

    private buildMarkers(): readonly FdUiCalendarMarker[] {
        const cycle = this.cycle();
        const { bleeding, records, confirmed } = buildCycleCalendarEntries(cycle);
        const markers: FdUiCalendarMarker[] = Array.from(bleeding, date => ({
            date,
            tone: 'danger',
            label: this.translateService.instant('CYCLE_TRACKING.CALENDAR_LOGGED_BLEEDING'),
        }));

        for (const range of confirmed) {
            this.addRangeMarkers(markers, {
                ...range,
                tone: 'danger',
                labelKey: 'CYCLE_TRACKING.CALENDAR_CONFIRMED_PERIOD',
            });
        }
        const detailedDays = new Set(
            [...cycle.symptoms, ...cycle.fertilitySignals, ...(cycle.dayNotes ?? [])].map(entry => toCycleDateKey(entry.date)),
        );
        for (const date of records) {
            if (!bleeding.has(date) || detailedDays.has(date)) {
                markers.push({ date, tone: 'brand', label: this.translateService.instant('CYCLE_TRACKING.BADGE_TRACKED') });
            }
        }

        const recordedPeriods = new Set(markers.filter(marker => marker.tone === 'danger').map(marker => marker.date));
        const prediction = resolveCyclePredictionRange(cycle.predictions);
        if (prediction !== null && prediction.end >= formatDateInputValue(this.today())) {
            this.addRangeMarkers(markers, {
                ...prediction,
                tone: 'warning',
                labelKey: 'CYCLE_TRACKING.CALENDAR_PREDICTED_PERIOD',
            });
        }

        return markers.filter(marker => marker.tone !== 'warning' || !recordedPeriods.has(marker.date));
    }

    private addRangeMarkers(markers: FdUiCalendarMarker[], range: MarkerRange): void {
        const startTime = new Date(range.start).getTime();
        const endTime = new Date(range.end).getTime();
        const label = this.translateService.instant(range.labelKey);
        for (let value = startTime; value <= endTime; value += DAY_MILLISECONDS) {
            markers.push({ date: toCycleDateKey(new Date(value).toISOString()), tone: range.tone, label });
        }
    }
}
