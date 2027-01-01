import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiEmptyStateComponent } from 'fd-ui-kit';

import { AdminLoadErrorComponent } from '../../../shared/feedback/admin-load-error';
import { AdminFeatureCardComponent } from '../components/admin-feature-card';
import { AdminFeaturesFacade } from '../lib/admin-features.facade';

@Component({
    selector: 'fd-admin-features',
    imports: [AdminFeatureCardComponent, AdminLoadErrorComponent, FdUiEmptyStateComponent, TranslatePipe],
    templateUrl: './admin-features.html',
    providers: [AdminFeaturesFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { class: 'fd-grid fd-gap-card-group' },
})
export class AdminFeaturesComponent {
    protected readonly features = inject(AdminFeaturesFacade);
}
