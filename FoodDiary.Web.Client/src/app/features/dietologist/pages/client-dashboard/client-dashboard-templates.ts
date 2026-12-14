import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import type { RecommendationTemplate } from '../../../../shared/models/dietologist.data';

@Component({
    selector: 'fd-client-dashboard-templates',
    imports: [TranslatePipe, FdUiButtonComponent],
    templateUrl: './client-dashboard-templates.html',
    styleUrl: './client-dashboard-templates.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientDashboardTemplatesComponent {
    public readonly templates = input.required<readonly RecommendationTemplate[]>();
    public readonly busy = input.required<boolean>();
    public readonly archivingIds = input.required<ReadonlySet<RecommendationTemplate['id']>>();
    public readonly selected = output<RecommendationTemplate>();
    public readonly archiveRequested = output<RecommendationTemplate>();
}
