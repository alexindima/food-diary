import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { resolveTranslateLanguage } from '../../../../shared/i18n/translate-language.utils';
import { formatDateInputValue } from '../../../../shared/lib/local-date.utils';
import { MeasurementUnitPipe, MeasurementValuePipe } from '../../../../shared/measurements/measurement-display.pipe';
import { RECENT_MEASUREMENT_LIMIT } from '../../../../shared/measurements/measurement-history.constants';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import type { WeightEntry } from '../../../../shared/models/weight-entry.data';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import { buildWeightEntryViewModels } from '../../lib/weight-history-chart.mapper';
import { getWeightChangeTone } from '../../lib/weight-history-progress.utils';

@Component({
    selector: 'fd-weight-history-entries-card',
    imports: [
        FdUiHintDirective,
        LocalizedNumberPipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        MeasurementUnitPipe,
        MeasurementValuePipe,
        TranslatePipe,
    ],
    templateUrl: './weight-history-entries-card.html',
    styleUrl: '../../pages/weight-history-page/weight-history-page.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeightHistoryEntriesCardComponent {
    protected readonly measurements = inject(MeasurementSystemService);
    private readonly translateService = inject(TranslateService);
    private readonly localDay = inject(CurrentLocalDayService);

    protected readonly locale = injectCurrentLanguage();

    public readonly isLoading = input.required<boolean>();
    public readonly entries = input.required<WeightEntry[]>();
    public readonly currentWeight = input.required<number | null>();
    public readonly desiredWeightKg = input.required<number | null>();
    protected readonly items = computed(() => {
        const today = formatDateInputValue(this.localDay.today());
        return buildWeightEntryViewModels(this.entries(), resolveTranslateLanguage(this.translateService)).map((item, index, items) => {
            const olderEntry = items.at(index + 1)?.entry;
            const change = olderEntry === undefined ? null : item.entry.weightKg - olderEntry.weightKg;
            return {
                ...item,
                isToday: item.entry.date.startsWith(today),
                change,
                tone: getWeightChangeTone(change, this.currentWeight(), this.desiredWeightKg()),
            };
        });
    });
    protected readonly visibleItems = computed(() => this.items().slice(0, RECENT_MEASUREMENT_LIMIT));
    protected readonly canToggleEntries = computed(() => this.items().length > RECENT_MEASUREMENT_LIMIT);

    public readonly editEntry = output<WeightEntry>();
    public readonly removeEntry = output<WeightEntry>();
    public readonly showAllEntries = output();
}
