import { computed, inject, InjectionToken, Service } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { catchError, concat, map, type Observable, of, switchMap, timer } from 'rxjs';

import { AuthService } from '../../services/auth.service';
import type { BillingOverview } from '../models/billing.models';

type PlanStatus = Pick<
    BillingOverview,
    'isPremium' | 'premiumTrialActive' | 'premiumTrialEndUtc' | 'subscriptionStatus' | 'currentPeriodEndUtc'
>;
export type PlanLookup = () => Observable<PlanStatus>;
type Plan = 'free' | 'premium' | 'trial';

const MAX_TIMER_DELAY_MS = 2_147_483_647;
const PLAN_KEYS = { free: 'SIDEBAR.PLAN_FREE', premium: 'SIDEBAR.PLAN_PRO', trial: 'PREMIUM_PAGE.STATUS.TRIALING' } as const;

export const READ_SUBSCRIPTION_PLAN = new InjectionToken<PlanLookup>('Read subscription plan');

@Service()
export class SubscriptionPlanService {
    private readonly auth = inject(AuthService);
    private readonly lookup = inject(READ_SUBSCRIPTION_PLAN, { optional: true });

    // Only Premium sessions need to distinguish trial access. Replacing the session cancels its read and expiry timer.
    private readonly status = rxResource({
        params: () => (this.lookup !== null && this.auth.isPremium() ? { owner: this.auth.getUserId(), lookup: this.lookup } : undefined),
        stream: ({ params }) => readPlan(params.lookup),
    });

    private readonly plan = computed<Plan>(() => (this.auth.isPremium() ? (this.status.value() ?? 'premium') : 'free'));
    public readonly isTrial = computed(() => this.plan() === 'trial');
    public readonly sidebarLabelKey = computed(() => PLAN_KEYS[this.plan()]);
    public readonly profileLabelKey = computed(() => (this.plan() === 'free' ? 'USER_MANAGE.SETTINGS.FREE' : this.sidebarLabelKey()));
}

function readPlan(lookup: PlanLookup): Observable<Plan> {
    return lookup().pipe(
        switchMap(status => {
            const plan = planFromStatus(status);
            const end = status.premiumTrialActive ? status.premiumTrialEndUtc : status.currentPeriodEndUtc;
            const delayMs = Date.parse(end ?? '') - Date.now();
            if (plan === 'trial' && delayMs > 0 && delayMs <= MAX_TIMER_DELAY_MS) {
                return concat(of(plan), timer(delayMs).pipe(switchMap(lookup), map(planFromStatus)));
            }
            return of(plan);
        }),
        catchError(() => of<Plan>('premium')),
    );
}

function planFromStatus(status: PlanStatus): Plan {
    if (!status.isPremium) {
        return 'free';
    }
    return status.premiumTrialActive || status.subscriptionStatus === 'trialing' ? 'trial' : 'premium';
}
