import { DecimalPipe, NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiSegmentedToggleComponent } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import { sampleServing } from '../../../lib/meal-samples';
import { measurements } from './measurement-samples';

const dinners = ['soup', 'bowl', 'salad', 'soup', 'salad', 'bowl', 'soup'] as const;
const firstDay = 3;
const friday = '7';
const saturday = '8';
const journalDates = ['6', '7', '8'];

@Component({
    selector: 'fd-journal-example',
    imports: [DecimalPipe, NgOptimizedImage, TranslatePipe, FdUiSegmentedToggleComponent],
    templateUrl: './journal-example.html',
    styleUrl: './journal-example.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class JournalExampleComponent {
    private readonly translate = inject(TranslateService);
    public readonly week = input.required<boolean>();
    protected readonly language = computed(() => this.translate.currentLang() ?? 'en');
    protected readonly dates = computed(() =>
        this.week()
            ? dinners.map((_, i) => ({ value: String(i + firstDay), label: String(i + firstDay) }))
            : journalDates.map(value => ({ value, labelKey: `SEO_PAGE.JOURNAL.DAY_${value}` })),
    );
    protected readonly dayOfMonth = linkedSignal({ source: this.week, computation: (): string => friday });
    private readonly previousDay = linkedSignal({ source: this.week, computation: (): string => saturday });
    protected readonly selected = computed(() => this.entry(this.dayOfMonth()));
    protected readonly comparison = computed(() => this.entry(this.previousDay()));

    protected chooseDay(day: string): void {
        this.previousDay.set(this.dayOfMonth());
        this.dayOfMonth.set(day);
    }

    private entry(day: string): { day: string; food: ReturnType<typeof sampleServing>; weight: number | undefined; note: string } {
        const index = Number(day) - firstDay;
        return {
            day,
            food: sampleServing(dinners[index] ?? 'salad'),
            weight: measurements.weight.values[index],
            note: `SEO_PAGE.JOURNAL.NOTE_${day}`,
        };
    }
}
