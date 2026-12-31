import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { parseCalendarDateUtc } from '../../../../../shared/lib/local-date.utils';
import { MeasurementSystemService } from '../../../../../shared/measurements/measurement-system.service';
import type { ClientPeriodComparison } from '../../../../../shared/models/dashboard.data';
import type { DietologistPermissions } from '../../../../../shared/models/dietologist.data';
import { createClientValueFormatting } from '../../../lib/client-value-formatting';
import { getSelectedPeriodLength, parsePeriod, toCalendarPeriod } from '../client-dashboard-lib/client-dashboard-period';
import { periodLabel } from '../client-dashboard-lib/client-nutrition-days';
import { clientPeriodMetrics } from '../client-dashboard-lib/client-period-metrics';

@Component({
    selector: 'fd-client-period-metrics',
    imports: [FdUiCardComponent, FdUiIconComponent, TranslatePipe],
    templateUrl: './client-period-metrics.html',
    styleUrl: './client-period-metrics.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientPeriodMetricsComponent {
    private readonly system = inject(MeasurementSystemService);
    private readonly translate = inject(TranslateService);
    private readonly language = injectCurrentLanguage();
    public readonly comparison = input.required<ClientPeriodComparison>();
    public readonly permissions = input.required<DietologistPermissions>();
    public readonly dateFrom = input.required<string>();
    public readonly dateTo = input.required<string>();
    private readonly includeYear = computed(
        () =>
            parseCalendarDateUtc(this.comparison().previousFrom)?.getUTCFullYear() !==
            parseCalendarDateUtc(this.dateTo())?.getUTCFullYear(),
    );
    protected readonly selected = computed(() => periodLabel(this.dateFrom(), this.dateTo(), this.language(), this.includeYear()));
    protected readonly previous = computed(() =>
        periodLabel(this.comparison().previousFrom, this.comparison().previousTo, this.language(), this.includeYear()),
    );
    protected readonly dateLabel = computed(() =>
        this.metrics().some(item => item.previous !== null) ? 'CLIENT_PERIODS.DATES' : 'CLIENT_PERIODS.EMPTY_DATES',
    );
    protected readonly metrics = computed(() => {
        const locale = this.language();
        const period = parsePeriod({ dateFrom: this.dateFrom(), dateTo: this.dateTo() });
        const translate = (key: string, data?: Record<string, string | number>): string => this.translate.instant(key, data);
        return period === null
            ? []
            : clientPeriodMetrics(this.comparison(), this.permissions(), getSelectedPeriodLength(toCalendarPeriod(period)), {
                  system: this.system,
                  locale,
                  translate,
                  format: createClientValueFormatting(locale, translate),
              });
    });
}
