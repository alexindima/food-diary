import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit';

import type { DietologistPermissions } from '../../../../../shared/models/dietologist.data';
import type { DietologistDashboardSnapshot } from '../../../lib/dietologist-dashboard.data';
import type { ClientFastingView, ClientHydrationView } from '../client-dashboard-lib/client-dashboard.mapper';
import { ClientDashboardFastingCardComponent } from './client-dashboard-fasting-card';
import { ClientDashboardHydrationCardComponent } from './client-dashboard-hydration-card';

@Component({
    selector: 'fd-client-overview-extras',
    imports: [ClientDashboardFastingCardComponent, ClientDashboardHydrationCardComponent, FdUiButtonComponent, TranslatePipe],
    templateUrl: './client-overview-extras.html',
    styleUrl: '../client-dashboard-sections.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientOverviewExtrasComponent {
    public readonly permissions = input.required<DietologistPermissions>();
    public readonly timeZoneId = input<string | null | undefined>(null);
    public readonly showPeriod = input.required<boolean>();
    public readonly hasAnyPermission = input.required<boolean>();
    public readonly hydration = input<ClientHydrationView | null>(null);
    public readonly fasting = input<ClientFastingView | null>(null);
    public readonly history = input<NonNullable<DietologistDashboardSnapshot['recentCompletedFasts']>>([]);
    public readonly choosePeriod = output();
}
