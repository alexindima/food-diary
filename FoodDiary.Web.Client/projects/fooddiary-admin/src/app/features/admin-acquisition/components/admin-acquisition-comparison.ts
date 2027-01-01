import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiLineChartComponent } from 'fd-ui-kit';

import { AdminLocalizationService } from '../../../shared/i18n/admin-localization.service';
import { AdminUtcDateTimePipe } from '../../../shared/i18n/admin-utc-date-time.pipe';
import { acquisitionTrend } from '../lib/admin-acquisition-trend';
import type { MarketingAttributionRange } from '../models/admin-acquisition-range';

@Component({
    selector: 'fd-admin-acquisition-comparison',
    imports: [AdminUtcDateTimePipe, DecimalPipe, TranslatePipe, FdUiCardComponent, FdUiLineChartComponent],
    templateUrl: './admin-acquisition-comparison.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { class: 'fd-grid fd-gap-card-group' },
})
export class AdminAcquisitionComparisonComponent {
    protected readonly locale = inject(AdminLocalizationService).language;

    public readonly report = input.required<MarketingAttributionRange | null>();
    protected readonly comparison = computed(() => {
        const report = this.report();
        if (report === null) {
            return null;
        }
        const trend = acquisitionTrend(report);
        const metrics = (['visits', 'signups', 'premiumStarts'] as const).map(key => ({
            key,
            current: report.current[key],
            previous: report.previous[key],
            delta: report.current[key] - report.previous[key],
            points: trend.map(day => ({ label: day.date, value: day[key] })),
        }));
        return { report, metrics, hasComparison: Date.parse(report.fromUtc) !== 0 };
    });
}
