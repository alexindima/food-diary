import { ChangeDetectionStrategy, Component, input, model, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit';

import type { ClientSummary, DietologistClientGoals } from '../../../../../shared/models/dietologist.data';
import type { DietologistDashboardSnapshot } from '../../../lib/dietologist-dashboard.data';
import type { ClientFastingView, ClientHydrationView } from '../client-dashboard-lib/client-dashboard.mapper';
import { ClientDashboardSummaryCardComponent } from './client-dashboard-summary-card';
import { ClientOverviewExtrasComponent } from './client-overview-extras';

@Component({
    selector: 'fd-client-overview',
    imports: [ClientDashboardSummaryCardComponent, ClientOverviewExtrasComponent, FdUiIconComponent, TranslatePipe],
    templateUrl: './client-overview.html',
    styleUrl: '../client-dashboard-sections.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientOverviewComponent {
    public readonly client = input.required<ClientSummary>();
    public readonly dateFrom = input.required<string>();
    public readonly dateTo = input.required<string>();
    public readonly selectedDay = input.required<string>();
    public readonly snapshot = input<DietologistDashboardSnapshot | null>(null);
    public readonly goals = input<DietologistClientGoals | null>(null);
    public readonly hydration = input<ClientHydrationView | null>(null);
    public readonly fasting = input<ClientFastingView | null>(null);
    public readonly loading = input(false);
    public readonly comparePrevious = model(false);
    public readonly hasNutrition = input.required<boolean>();
    public readonly hasPeriodFilterPermission = input.required<boolean>();
    public readonly hasAnyPermission = input.required<boolean>();
    public readonly choosePeriod = output();
    public readonly daySelected = output<string>();
}
