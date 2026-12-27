import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { AuthService } from '../../services/auth.service';
import { type PlanLookup, READ_SUBSCRIPTION_PLAN, SubscriptionPlanService } from './subscription-plan.service';

const premium = {
    isPremium: true,
    premiumTrialActive: false,
    premiumTrialEndUtc: null,
    subscriptionStatus: 'active',
    currentPeriodEndUtc: null,
};
const trial = { ...premium, premiumTrialActive: true };

function setup(): {
    isPremium: WritableSignal<boolean>;
    owner: WritableSignal<string>;
    lookup: Mock<PlanLookup>;
    service: SubscriptionPlanService;
} {
    const isPremium = signal(false);
    const owner = signal('account-a');
    const lookup = vi.fn<PlanLookup>(() => of(premium));
    TestBed.configureTestingModule({
        providers: [
            { provide: AuthService, useValue: { isPremium, getUserId: owner } },
            { provide: READ_SUBSCRIPTION_PLAN, useValue: lookup },
        ],
    });
    return { isPremium, owner, lookup, service: TestBed.inject(SubscriptionPlanService) };
}

describe('Subscription plan labels', () => {
    it('shares a single read between the profile and the sidebar only for Premium sessions', async () => {
        const { isPremium, lookup, service } = setup();
        TestBed.tick();
        expect(service.profileLabelKey()).toBe('USER_MANAGE.SETTINGS.FREE');
        expect(service.sidebarLabelKey()).toBe('SIDEBAR.PLAN_FREE');
        expect(lookup).not.toHaveBeenCalled();

        lookup.mockReturnValueOnce(of(trial));
        isPremium.set(true);
        TestBed.tick();
        await vi.waitFor(() => {
            expect(service.profileLabelKey()).toBe('PREMIUM_PAGE.STATUS.TRIALING');
        });
        expect(service.isTrial()).toBe(true);
        expect(service.sidebarLabelKey()).toBe('PREMIUM_PAGE.STATUS.TRIALING');
        expect(lookup).toHaveBeenCalledOnce();

        isPremium.set(false);
        TestBed.tick();
        expect(service.sidebarLabelKey()).toBe('SIDEBAR.PLAN_FREE');
        expect(lookup).toHaveBeenCalledOnce();
    });

    it('uses the role if the overview is unavailable and discards delayed responses from a previous account', async () => {
        const { isPremium, owner, lookup, service } = setup();
        const previous = new Subject<typeof premium>();
        lookup.mockReturnValueOnce(previous).mockReturnValueOnce(throwError(() => new Error('offline')));
        isPremium.set(true);
        TestBed.tick();
        expect(previous.observed).toBe(true);

        owner.set('account-b');
        TestBed.tick();
        await vi.waitFor(() => {
            expect(previous.observed).toBe(false);
        });
        previous.next(trial);
        expect(lookup).toHaveBeenCalledTimes(2);
        expect(service.profileLabelKey()).toBe('SIDEBAR.PLAN_PRO');
        expect(service.sidebarLabelKey()).toBe('SIDEBAR.PLAN_PRO');
    });

    it('rechecks the current plan when an active trial ends without polling', async () => {
        const { isPremium, lookup, service } = setup();
        const trialMs = 1000;
        vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
        try {
            lookup.mockReturnValueOnce(of({ ...trial, premiumTrialEndUtc: new Date(Date.now() + trialMs).toISOString() }));
            isPremium.set(true);
            TestBed.tick();
            await vi.advanceTimersByTimeAsync(trialMs - 1);
            expect(service.profileLabelKey()).toBe('PREMIUM_PAGE.STATUS.TRIALING');
            expect(lookup).toHaveBeenCalledOnce();

            await vi.advanceTimersByTimeAsync(1);
            expect(lookup).toHaveBeenCalledTimes(2);
            expect(service.profileLabelKey()).toBe('SIDEBAR.PLAN_PRO');
        } finally {
            vi.useRealTimers();
        }
    });

    it('shows provider trials only while access is active', async () => {
        const { isPremium, owner, lookup, service } = setup();
        const providerTrial = { ...premium, subscriptionStatus: 'trialing' };
        lookup.mockReturnValueOnce(of(providerTrial)).mockReturnValueOnce(of({ ...providerTrial, isPremium: false }));
        isPremium.set(true);
        TestBed.tick();
        await vi.waitFor(() => {
            expect(service.sidebarLabelKey()).toBe('PREMIUM_PAGE.STATUS.TRIALING');
        });
        owner.set('account-b');
        TestBed.tick();
        await vi.waitFor(() => {
            expect(service.sidebarLabelKey()).toBe('SIDEBAR.PLAN_FREE');
        });
    });
});
