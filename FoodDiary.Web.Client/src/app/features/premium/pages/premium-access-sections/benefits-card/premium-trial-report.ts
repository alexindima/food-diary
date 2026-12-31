import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';
import { PremiumTrialProgressFacade } from '../../../lib/premium-trial-progress.facade';

const MINIMUM_LOGGED_DAYS = 4;

@Component({
    selector: 'fd-premium-trial-report',
    imports: [SkeletonComponent, TranslatePipe],
    templateUrl: './premium-trial-report.html',
    styleUrl: './premium-trial-report.scss',
    providers: [PremiumTrialProgressFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PremiumTrialReportComponent {
    protected readonly progress = inject(PremiumTrialProgressFacade);
    protected readonly steps = Array.from({ length: MINIMUM_LOGGED_DAYS }, (_, index) => index + 1);
}
