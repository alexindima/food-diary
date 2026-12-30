import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent, FdUiStatusBadgeComponent } from 'fd-ui-kit';

import { AuthService } from '../../../../services/auth.service';
import { PrivacyConsentFacade } from '../../../../shared/privacy/privacy-consent.facade';
import { READ_ASSISTANT_CONSENT } from '../../../nutrition-assistant/contracts/assistant-availability';

@Component({
    selector: 'fd-privacy-assistant-link',
    imports: [NgOptimizedImage, RouterLink, TranslatePipe, FdUiIconComponent, FdUiStatusBadgeComponent],
    templateUrl: './privacy-assistant-link.html',
    styleUrl: './privacy-assistant-link.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PrivacyAssistantLinkComponent {
    private readonly auth = inject(AuthService);
    private readonly privacy = inject(PrivacyConsentFacade);
    private readonly readConsent = inject(READ_ASSISTANT_CONSENT);
    private readonly navigating = inject(Router).currentNavigation;
    // Assistant consent is bound to the current health and recognition grants.
    private readonly health = computed(() => this.privacy.state()?.healthAcceptedAtUtc);
    private readonly ai = computed(() => this.privacy.state()?.aiAcceptedAtUtc);
    private readonly consent = rxResource({
        // Rollout refresh can briefly recreate this row while the next route is still loading.
        params: () =>
            this.navigating() === null
                ? { user: this.auth.getUserId(), session: this.auth.getSessionKey(), health: this.health(), ai: this.ai() }
                : undefined,
        stream: () => this.readConsent(),
    });
    protected readonly status = computed(() => (this.consent.error() === undefined ? this.consent.value() : 'unknown'));
}
