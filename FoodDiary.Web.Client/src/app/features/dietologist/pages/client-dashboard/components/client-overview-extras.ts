import { ChangeDetectionStrategy, Component, input, model, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCheckboxComponent } from 'fd-ui-kit';

import type { DietologistPermissions } from '../../../../../shared/models/dietologist.data';
import type { ClientPeriodComparison, DietologistDashboardSnapshot } from '../../../lib/dietologist-dashboard.data';
import type { ClientFastingView, ClientHydrationView } from '../client-dashboard-lib/client-dashboard.mapper';
import { ClientDashboardFastingCardComponent } from './client-dashboard-fasting-card';
import { ClientDashboardHydrationCardComponent } from './client-dashboard-hydration-card';
import { ClientNutritionPeriodComponent } from './client-nutrition-period';
import { ClientPeriodMetricsComponent } from './client-period-metrics';

@Component({
    selector: 'fd-client-overview-extras',
    imports: [
        ClientDashboardFastingCardComponent,
        ClientDashboardHydrationCardComponent,
        ClientNutritionPeriodComponent,
        ClientPeriodMetricsComponent,
        FdUiCheckboxComponent,
        TranslatePipe,
    ],
    templateUrl: './client-overview-extras.html',
    styleUrl: '../client-dashboard-sections.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientOverviewExtrasComponent {
    public readonly permissions = input.required<DietologistPermissions>();
    public readonly timeZoneId = input<string | null | undefined>(null);
    public readonly showPeriod = input.required<boolean>();
    public readonly dateFrom = input.required<string>();
    public readonly dateTo = input.required<string>();
    public readonly comparePrevious = model(false);
    public readonly comparison = input<ClientPeriodComparison | null>();
    public readonly hasAnyPermission = input.required<boolean>();
    public readonly hydration = input<ClientHydrationView | null>(null);
    public readonly fasting = input<ClientFastingView | null>(null);
    public readonly history = input<NonNullable<DietologistDashboardSnapshot['recentCompletedFasts']>>([]);
    public readonly choosePeriod = output();
}
