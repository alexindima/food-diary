import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiSegmentedToggleComponent } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import { JournalExampleComponent } from './journal-example';
import { measurementSeries, measurementWeek, weightSummary } from './measurement-samples';

@Component({
    selector: 'fd-history-example',
    imports: [TranslatePipe, DecimalPipe, FdUiSegmentedToggleComponent, JournalExampleComponent],
    templateUrl: './history-example.html',
    styleUrl: './history-example.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HistoryExampleComponent {
    private readonly translate = inject(TranslateService);
    public readonly topic = input.required<string>();
    protected readonly language = computed(() => this.translate.currentLang() ?? 'en');
    protected readonly journal = computed(() => this.topic() === 'FOOD_LOG_PAGE' || this.topic() === 'WEIGHT_LOSS_APP_PAGE');
    protected readonly compare = computed(() => this.topic() === 'BODY_PROGRESS_TRACKER_PAGE');
    protected readonly summary = weightSummary;
    protected readonly options = measurementWeek.map(day => ({ value: day, label: day }));
    protected readonly dayOfMonth = linkedSignal<string>(() => (this.compare() ? '8' : '9'));
    protected readonly charts = computed(() => (this.compare() ? measurementSeries.both : measurementSeries.weight));
    protected readonly selected = computed(() =>
        this.charts().map(series => ({
            ...series,
            reading: series.points.find(point => point.day === this.dayOfMonth())?.value,
        })),
    );

    // Both plots and the keyboard-accessible date picker share the same seven columns.
    protected selectColumn(event: PointerEvent): void {
        if (event.button !== 0 || !(event.currentTarget instanceof SVGSVGElement)) {
            return;
        }
        const bounds = event.currentTarget.getBoundingClientRect();
        const day = measurementWeek[Math.floor(((event.clientX - bounds.left) / bounds.width) * measurementWeek.length)];
        if (day !== undefined) {
            this.dayOfMonth.set(day);
        }
    }
}
