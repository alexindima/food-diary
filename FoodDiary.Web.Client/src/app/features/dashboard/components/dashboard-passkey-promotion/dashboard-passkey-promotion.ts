import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiCardFooterDirective, FdUiCardTitleDirective, FdUiIconComponent } from 'fd-ui-kit';

import { PasskeyPromotionFacade } from '../../lib/passkey-promotion.facade';

@Component({
    selector: 'fd-dashboard-passkey-promotion',
    imports: [FdUiCardFooterDirective, FdUiCardTitleDirective, TranslatePipe, FdUiButtonComponent, FdUiCardComponent, FdUiIconComponent],
    templateUrl: './dashboard-passkey-promotion.html',
    styleUrl: './dashboard-passkey-promotion.scss',
    providers: [PasskeyPromotionFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardPasskeyPromotionComponent {
    protected readonly promotion = inject(PasskeyPromotionFacade);
    protected readonly feedbackKey = computed(() => {
        const state = this.promotion.status();
        if (state === 'cancelled') {
            return 'DASHBOARD.PASSKEY_PROMOTION.CANCELLED';
        }
        return state === 'error' ? 'DASHBOARD.PASSKEY_PROMOTION.ERROR' : null;
    });
}
