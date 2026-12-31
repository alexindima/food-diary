import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import type { ClientSummary } from '../../../../../shared/models/dietologist.data';
import type { ClientDashboardSection, ClientProfileDetail } from '../client-dashboard-lib/client-dashboard.mapper';
@Component({
    selector: 'fd-client-access-summary',
    imports: [TranslatePipe, FdUiIconComponent],
    templateUrl: './client-access-summary.html',
    styleUrl: '../client-dashboard-sections.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientAccessSummaryComponent {
    public readonly client = input.required<ClientSummary>();
    public readonly profileDetails = input.required<ClientProfileDetail[]>();
    public readonly visibleSections = input.required<ClientDashboardSection[]>();
}
