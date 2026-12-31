import { isPlatformBrowser } from '@angular/common';
import { computed, inject, Injectable, PLATFORM_ID } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { catchError, of } from 'rxjs';

import { AuthService } from '../../../services/auth.service';
import { PrivacyConsentFacade } from '../../../shared/privacy/privacy-consent.facade';
import { PremiumTrialProgressService, type TrialProgress } from '../api/premium-trial-progress.service';

const UNKNOWN: TrialProgress = { state: 'unknown', days: null };
export const MINIMUM_COMPARABLE_DAYS = 4;
const HINTS = {
    collecting: 'PREMIUM_PAGE.TRIAL_REPORT.REQUIREMENTS',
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
    public readonly comparableDays = computed(() => {
        const days = this.progress.value().comparableDays;
        return days === null || days === undefined ? null : Math.min(days, MINIMUM_COMPARABLE_DAYS);
    });
    public readonly hint = computed(() =>
        (this.comparableDays() ?? 0) >= MINIMUM_COMPARABLE_DAYS ? 'PREMIUM_PAGE.TRIAL_REPORT.COMPLETE' : HINTS[this.progress.value().state],
    );
}
