import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';

import { CalendarDatePipe } from '../../../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import type { ClientBodyMeasurementView } from '../client-dashboard-lib/client-dashboard.mapper';

@Component({
    selector: 'fd-client-dashboard-summary-card',
    imports: [CalendarDatePipe, TranslatePipe, FdUiCardComponent],
    templateUrl: './client-dashboard-summary-card.html',
    styleUrl: './client-dashboard-summary-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientDashboardSummaryCardComponent {
    protected readonly locale = injectCurrentLanguage();
    public readonly titleKey = input('');
    public readonly summary = input<ClientBodyMeasurementView | null>(null);
}
