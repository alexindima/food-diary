import { isPlatformBrowser } from '@angular/common';
import { computed, inject, Injectable, PLATFORM_ID } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { catchError, of } from 'rxjs';

import { AuthService } from '../../../services/auth.service';
import { PrivacyConsentFacade } from '../../../shared/privacy/privacy-consent.facade';
import { PremiumTrialProgressService, type TrialProgress } from '../api/premium-trial-progress.service';

const UNKNOWN: TrialProgress = { state: 'unknown', days: null };
export const MINIMUM_LOGGED_DAYS = 4;
const HINTS = {
    collecting: 'PREMIUM_PAGE.TRIAL_REPORT.ACTIVE',
    consent: 'PREMIUM_PAGE.TRIAL_REPORT.CONSENT',
    disabled: 'PREMIUM_PAGE.TRIAL_REPORT.DISABLED',
    unknown: 'PREMIUM_PAGE.TRIAL_REPORT.UNKNOWN',
} as const;

@Injectable()
export class PremiumTrialProgressFacade {
    private readonly api = inject(PremiumTrialProgressService);
    private readonly auth = inject(AuthService);
    private readonly privacy = inject(PrivacyConsentFacade);
    private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
    private readonly acceptedAt = computed(() => this.privacy.state()?.weeklyAnalysisAcceptedAtUtc ?? null);
    private readonly progress = rxResource({
        params: () => {
            const account = this.auth.getUserId();
            return account !== null && this.browser ? { account, consent: this.acceptedAt() } : undefined;
        },
        stream: () => this.api.read().pipe(catchError(() => of(UNKNOWN))),
        defaultValue: UNKNOWN,
    });
    public readonly loading = this.progress.isLoading;
    public readonly days = computed(() => this.progress.value().days);
    public readonly available = computed(() => {
        const state = this.progress.value().state;
        return state === 'collecting' || state === 'consent';
    });
    private readonly enoughDays = computed(() => (this.days() ?? 0) >= MINIMUM_LOGGED_DAYS);
    public readonly enable = computed(() => this.enoughDays() && this.progress.value().state === 'consent');
    public readonly countLabel = computed(() => {
        if (!this.enoughDays()) {
            return 'PREMIUM_PAGE.TRIAL_REPORT.DAYS';
        }
        return this.days() === MINIMUM_LOGGED_DAYS ? 'PREMIUM_PAGE.TRIAL_REPORT.MINIMUM' : 'PREMIUM_PAGE.TRIAL_REPORT.MORE';
    });
    public readonly hint = computed(() =>
        this.enoughDays() ? 'PREMIUM_PAGE.TRIAL_REPORT.REQUIREMENTS' : HINTS[this.progress.value().state],
    );
}
