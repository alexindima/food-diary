import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';
import { map } from 'rxjs';

import { SubscriptionPlanService } from '../../../shared/auth/subscription-plan.service';
import { canInvite, WeeklyAnalysisInvitationService } from '../../../shared/privacy/weekly-analysis-invitation.service';

@Component({
    selector: 'fd-weekly-analysis-offer',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiCardComponent, FdUiIconComponent],
    templateUrl: './weekly-analysis-offer.html',
    styleUrl: './weekly-analysis-offer.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[hidden]': '!visible()' },
})
export class WeeklyAnalysisOfferComponent {
    protected readonly offers = inject(WeeklyAnalysisInvitationService);
    protected readonly trial = inject(SubscriptionPlanService).isTrial;
    public readonly active = input(true);
    private readonly status = rxResource({
        params: () => (this.active() ? (this.offers.candidate() ?? undefined) : undefined),
        stream: ({ params }) => this.offers.read().pipe(map(state => (canInvite(state) ? params : null))),
    });
    protected readonly visible = computed(() => (this.status.hasValue() ? this.status.value() : null));
}
