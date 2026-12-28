import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiChartLegendComponent, FdUiLineChartComponent } from 'fd-ui-kit';

import { LocalizationService } from '../../../../shared/i18n/localization.service';
import { resolveAppLocale } from '../../../../shared/lib/locale.constants';
import type { FastingCheckIn } from '../../../../shared/models/fasting.data';
import {
    FASTING_CHECK_IN_MAX_LEVEL,
    FASTING_CHECK_IN_METRICS,
    FASTING_CHECK_IN_MIN_LEVEL,
    recordedFastingLevel,
} from '../../lib/fasting-page.constants';
import { fastingDayKey, fastingTime } from '../../lib/fasting-time';

@Component({
    selector: 'fd-fasting-check-in-chart',
    imports: [TranslatePipe, FdUiLineChartComponent, FdUiChartLegendComponent],
    templateUrl: './fasting-check-in-chart.html',
    styleUrl: './fasting-check-in-chart.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingCheckInChartComponent {
    private readonly translateService = inject(TranslateService);
    private readonly localizationService = inject(LocalizationService);

    public readonly checkIns = input.required<readonly FastingCheckIn[]>();
    public readonly timeZone = input<string>();

    protected readonly minLevel = FASTING_CHECK_IN_MIN_LEVEL;
    protected readonly maxLevel = FASTING_CHECK_IN_MAX_LEVEL;
    protected readonly series = computed(() => {
        const readings = this.checkIns()
            .map(checkIn => ({ checkIn, timestamp: new Date(checkIn.checkedInAtUtc).getTime() }))
            .sort((left, right) => left.timestamp - right.timestamp);
        const first = readings[0];
        const last = readings.at(-1);
        const timeZone = this.timeZone();
        const spansDays =
            first !== undefined &&
            last !== undefined &&
            fastingDayKey(new Date(first.timestamp), timeZone) !== fastingDayKey(new Date(last.timestamp), timeZone);
        const date = spansDays
            ? new Intl.DateTimeFormat(resolveAppLocale(this.localizationService.getCurrentLanguage()), {
                  timeZone,
                  day: 'numeric',
                  month: 'short',
              })
            : null;
        const start = first?.timestamp ?? 0;
        const timeRange = (last?.timestamp ?? start) - start;
        const plottedReadings = readings.map(({ checkIn, timestamp }) => {
            const instant = new Date(timestamp);
            const time = fastingTime(instant, timeZone);
            return {
                checkIn,
                label: date === null ? time : `${time}\n${date.format(instant)}`,
                xPosition: timeRange > 0 ? (timestamp - start) / timeRange : undefined,
            };
        });
        return FASTING_CHECK_IN_METRICS.map(metric => ({
            label: this.translateService.instant(metric.label),
            color: metric.color,
            points: plottedReadings.map(({ checkIn, label, xPosition }) => ({
                label,
                xPosition,
                value: recordedFastingLevel(checkIn[metric.field]),
            })),
        }));
    });
}
