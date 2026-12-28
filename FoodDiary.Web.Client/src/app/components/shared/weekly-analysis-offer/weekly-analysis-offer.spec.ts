import { inject, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA, FdUiDialogRef, FdUiDialogService } from 'fd-ui-kit';
import { firstValueFrom, type Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { AuthService } from '../../../services/auth.service';
import { type UserPrivacyState, UserService } from '../../../shared/api/user.service';
import { SubscriptionPlanService } from '../../../shared/auth/subscription-plan.service';
import { BrowserNotificationCapabilityService } from '../../../shared/notifications/browser-notification-capability.service';
import { NotificationService } from '../../../shared/notifications/notification.service';
import { PushNotificationService } from '../../../shared/notifications/push-notification.service';
import { BrowserStorageService } from '../../../shared/platform/browser-storage.service';
import { PrivacyConsentFacade } from '../../../shared/privacy/privacy-consent.facade';
import { PrivacyConsentPurpose } from '../../../shared/privacy/privacy-consent-purpose';
import { PRIVACY_NOTICE_VERSION, WEEKLY_ANALYSIS_NOTICE_VERSION } from '../../../shared/privacy/privacy-notice-version';
import type { WeeklyInvitation } from '../../../shared/privacy/weekly-analysis-invitation';
import { WeeklyAnalysisInvitationService } from '../../../shared/privacy/weekly-analysis-invitation.service';
import { WeeklyAnalysisOfferComponent } from './weekly-analysis-offer';
import { WeeklyAnalysisOfferFacade } from './weekly-analysis-offer.facade';
import { WeeklyAnalysisOfferDialogComponent } from './weekly-analysis-offer-dialog';

const accepted = '2026-12-27T06:00:00Z';
class OfferTest {
    public readonly owner = signal('owner');
    public readonly premium = signal(true);
    public readonly impersonating = signal(false);
    public readonly supported = signal(true);
    public readonly storage = new Map<string, string>();
    public readonly permission = vi.fn<() => Promise<NotificationPermission | 'unsupported'>>().mockResolvedValue('granted');
    public readonly subscribe = vi.fn<() => Promise<string>>().mockResolvedValue('subscribed');
    public readonly update = vi.fn(() => of({ weeklyAnalysisPushEnabled: true, pushNotificationsEnabled: true }));
    public readonly close = vi.fn();
    public readonly open = vi.fn(() => ({ afterClosed: (): Observable<boolean> => of(true), close: vi.fn() }));
    public readonly initial: UserPrivacyState;
    public readonly offers: WeeklyAnalysisInvitationService;
    public readonly choose;
    public readonly read;
    public constructor(changes: Partial<UserPrivacyState>) {
        const { owner, premium, impersonating, storage, permission, subscribe, update, open } = this;
        const initial: UserPrivacyState = {
            noticeVersion: PRIVACY_NOTICE_VERSION,
            weeklyAnalysisNoticeVersion: WEEKLY_ANALYSIS_NOTICE_VERSION,
            weeklyAnalysisAcceptedAtUtc: null,
            healthDeclinedAtUtc: null,
            marketingAcceptedAtUtc: null,
            weeklyAnalysisAvailable: true,
            weeklyAnalysisPushAvailable: true,
            aiAcceptedAtUtc: accepted,
            healthAcceptedAtUtc: accepted,
            ...changes,
        };
        this.initial = initial;
        const state = signal(initial);
        this.choose = vi.fn((purpose: number): boolean => {
            if (purpose === PrivacyConsentPurpose.AiProcessing) {
                state.update(value => ({ ...value, aiAcceptedAtUtc: accepted }));
            } else {
                state.update(value => ({ ...value, weeklyAnalysisAcceptedAtUtc: accepted }));
            }
            return true;
        });
        this.read = vi.fn(() => of(initial));
        TestBed.configureTestingModule({
            imports: [WeeklyAnalysisOfferComponent, WeeklyAnalysisOfferDialogComponent],
            providers: [
                provideTranslateTesting(),
                {
                    provide: FD_UI_DIALOG_DATA,
                    useFactory: (): WeeklyInvitation => ({
                        owner: 'owner',
                        trial: true,
                        privacy: initial,
                        currentOwner: inject(WeeklyAnalysisInvitationService).owner,
                    }),
                },
                { provide: FdUiDialogRef, useValue: { close: this.close } },
                { provide: FdUiDialogService, useValue: { open } },
                { provide: AuthService, useValue: { getUserId: owner, isPremium: premium, isImpersonating: impersonating } },
                { provide: SubscriptionPlanService, useValue: { isTrial: signal(false) } },
                {
                    provide: BrowserStorageService,
                    useValue: {
                        getItem: (_scope: string, key: string): string | null => storage.get(key) ?? null,
                        setItem: (_scope: string, key: string, value: string): void => {
                            storage.set(key, value);
                        },
                    },
                },
                { provide: UserService, useValue: { getPrivacy: this.read } },
                {
                    provide: PrivacyConsentFacade,
                    useValue: {
                        state,
                        chooseAsync: this.choose,
                        busy: signal(false),
                        failed: signal(false),
                        ensureHealthConsentAsync: async (): Promise<boolean> => {
                            const granted = await firstValueFrom(of(true));
                            state.update(value => ({ ...value, healthAcceptedAtUtc: accepted }));
                            return granted;
                        },
                    },
                },
                { provide: BrowserNotificationCapabilityService, useValue: { requestPermissionAsync: permission } },
                { provide: PushNotificationService, useValue: { isSupported: this.supported, ensureSubscriptionAsync: subscribe } },
                { provide: NotificationService, useValue: { updateNotificationPreferences: update } },
            ],
        });
        this.offers = TestBed.inject(WeeklyAnalysisInvitationService);
    }

    public readonly dialog = (): { fixture: ComponentFixture<WeeklyAnalysisOfferDialogComponent>; vm: WeeklyAnalysisOfferFacade } => {
        const fixture = TestBed.createComponent(WeeklyAnalysisOfferDialogComponent);
        fixture.detectChanges();
        return { fixture, vm: fixture.debugElement.injector.get(WeeklyAnalysisOfferFacade) };
    };
}
function setup(changes: Partial<UserPrivacyState> = {}): OfferTest {
    return new OfferTest(changes);
}

describe('Weekly review invitation', () => {
    it('shows a Premium card, remembers dismissal per owner and never saves consent on dismissal', async () => {
        const { offers, owner, choose, storage, read } = setup();
        const fixture = TestBed.createComponent(WeeklyAnalysisOfferComponent);
        await fixture.whenStable();
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('WEEKLY_OFFER.PREMIUM');
        expect(read).toHaveBeenCalledWith(true);
        offers.dismiss('owner');
        await fixture.whenStable();
        expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('WEEKLY_OFFER.PREMIUM');
        expect(storage.size).toBe(1);
        owner.set('other');
        expect(offers.candidate()).toBe('other');
        expect(choose).not.toHaveBeenCalled();
    });

    it('hides the card and defers privacy reads while another onboarding offer is visible', async () => {
        const { read } = setup();
        const fixture = TestBed.createComponent(WeeklyAnalysisOfferComponent);
        fixture.componentRef.setInput('active', false);
        await fixture.whenStable();
        expect(read).not.toHaveBeenCalled();
        fixture.componentRef.setInput('active', true);
        await fixture.whenStable();
        expect(read).toHaveBeenCalledOnce();
        fixture.componentRef.setInput('active', false);
        await fixture.whenStable();
        expect((fixture.nativeElement as HTMLElement).hidden).toBe(true);
    });

    it.each([{ weeklyAnalysisAvailable: false }, { weeklyAnalysisAcceptedAtUtc: accepted }, { weeklyAnalysisNoticeVersion: 'old' }])(
        'skips ineligible privacy state %o',
        async changes => {
            const { offers, open } = setup(changes);
            await offers.openAsync(true);
            expect(open).not.toHaveBeenCalled();
        },
    );

    it('does not read for free, impersonated or changed sessions', async () => {
        const { offers, premium, impersonating, read } = setup();
        premium.set(false);
        await offers.openAsync(false);
        premium.set(true);
        impersonating.set(true);
        await offers.openAsync(false);
        impersonating.set(false);
        offers.afterTrial('other');
        expect(read).not.toHaveBeenCalled();
    });

    it('deduplicates prompts and drops stale reads on account change', async () => {
        const { offers, read, open, owner, initial } = setup();
        const pending = new Subject<UserPrivacyState>();
        read.mockReturnValueOnce(pending);
        const first = offers.openAsync(true);
        await offers.openAsync(true);
        owner.set('other');
        pending.next(initial);
        await first;
        expect(read).toHaveBeenCalledOnce();
        expect(open).not.toHaveBeenCalled();
    });

    it('opens a trial invitation without changing the privacy choice', async () => {
        const { offers, open, choose, initial } = setup();
        await offers.openAsync(true);
        expect(open).toHaveBeenCalledWith(
            WeeklyAnalysisOfferDialogComponent,
            expect.objectContaining({ data: { owner: 'owner', currentOwner: offers.owner, trial: true, privacy: initial } }),
        );
        expect(choose).not.toHaveBeenCalled();
    });
});

describe('Weekly consent and optional push', () => {
    it('requires separate health, AI and weekly actions', async () => {
        const { dialog, choose, permission, update } = setup({ healthAcceptedAtUtc: null, aiAcceptedAtUtc: null });
        const { vm, fixture } = dialog();
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('WEEKLY_OFFER.TRIAL');
        expect(vm.step()).toBe('health');
        await vm.advanceAsync();
        expect(vm.step()).toBe('ai');
        await vm.advanceAsync();
        expect(choose).toHaveBeenCalledExactlyOnceWith(PrivacyConsentPurpose.AiProcessing, true);
        expect(vm.step()).toBe('weekly');
        await vm.advanceAsync();
        expect(choose).toHaveBeenLastCalledWith(PrivacyConsentPurpose.WeeklyNutritionAnalysis, true);
        expect(vm.step()).toBe('push');
        expect(permission).not.toHaveBeenCalled();
        expect(update).not.toHaveBeenCalled();
    });
});

describe('Weekly review notifications', () => {
    it('requests push only after consent and sends only the two selected preferences', async () => {
        const { dialog, permission, subscribe, update, choose } = setup();
        const { vm } = dialog();
        await Promise.all([vm.advanceAsync(), vm.advanceAsync()]);
        expect(choose).toHaveBeenCalledOnce();
        await vm.advanceAsync();
        expect(permission).toHaveBeenCalledOnce();
        expect(subscribe).toHaveBeenCalledOnce();
        expect(update).toHaveBeenCalledExactlyOnceWith({ pushNotificationsEnabled: true, weeklyAnalysisPushEnabled: true });
        expect(vm.outcome()).toBe('subscribed');
    });

    it('stops on AI dismissal without saving consent or requesting notifications', async () => {
        const { dialog, open, choose, permission } = setup({ aiAcceptedAtUtc: null });
        open.mockReturnValueOnce({ afterClosed: (): Observable<boolean> => of(false), close: vi.fn() });
        const { vm } = dialog();
        await vm.advanceAsync();
        expect(vm.step()).toBe('ai');
        expect(vm.failed()).toBe(false);
        expect(choose).not.toHaveBeenCalled();
        expect(permission).not.toHaveBeenCalled();
    });

    it('keeps the review on devices without push support', async () => {
        const { dialog, supported, permission } = setup();
        supported.set(false);
        const { vm } = dialog();
        await vm.advanceAsync();
        expect(vm.saved()).toBe(true);
        expect(vm.step()).toBe('done');
        expect(vm.outcome()).toBe('unsupported');
        expect(permission).not.toHaveBeenCalled();
    });

    it('never offers push if delivery is paused', async () => {
        const { dialog, permission } = setup({ weeklyAnalysisPushAvailable: false });
        const { vm } = dialog();
        await vm.advanceAsync();
        expect(vm.step()).toBe('done');
        expect(permission).not.toHaveBeenCalled();
    });

    it('keeps the review after permission denial', async () => {
        const { dialog, permission, subscribe, update } = setup();
        const { vm } = dialog();
        permission.mockResolvedValueOnce('denied');
        await vm.advanceAsync();
        await vm.advanceAsync();
        expect(vm.saved()).toBe(true);
        expect(vm.outcome()).toBe('blocked');
        expect(subscribe).not.toHaveBeenCalled();
        expect(update).not.toHaveBeenCalled();
    });

    it('retries a preference failure without resubmitting consent', async () => {
        const { dialog, update, choose } = setup();
        update.mockReturnValueOnce(throwError(() => new Error('offline')));
        const { vm } = dialog();
        await vm.advanceAsync();
        await vm.advanceAsync();
        expect(vm.failed()).toBe(true);
        expect(vm.saved()).toBe(true);
        await vm.advanceAsync();
        expect(vm.outcome()).toBe('subscribed');
        expect(choose).toHaveBeenCalledOnce();
    });

    it('never updates a different account after subscribing', async () => {
        const { dialog, subscribe, owner, update } = setup();
        const subscription = new Subject<string>();
        subscribe.mockReturnValueOnce(firstValueFrom(subscription));
        const { vm } = dialog();
        await vm.advanceAsync();
        const pending = vm.advanceAsync();
        await vi.waitFor(() => {
            expect(subscribe).toHaveBeenCalledOnce();
        });
        owner.set('other');
        subscription.next('subscribed');
        await pending;
        expect(update).not.toHaveBeenCalled();
    });
});

describe('Invitation lifetime', () => {
    it('respects an earlier dismissal and does not write preferences for another account', async () => {
        const { offers, storage, owner, open } = setup();
        storage.set(`fd_weekly_invitation:${WEEKLY_ANALYSIS_NOTICE_VERSION}:owner`, 'dismissed');
        expect(offers.candidate()).toBeNull();
        owner.set('second');
        offers.dismiss('owner');
        expect(offers.candidate()).toBe('second');
        open.mockReturnValueOnce({ afterClosed: (): Observable<boolean> => of(false), close: vi.fn() });
        offers.afterTrial('second');
        await vi.waitFor(() => {
            expect(storage.size).toBe(2);
        });
        expect(offers.candidate()).toBeNull();
    });

    it('drops an invitation during lazy loading after logout', async () => {
        const { offers, owner, open } = setup();
        const pending = offers.openAsync(true);
        await firstValueFrom(of(true));
        owner.set('second');
        await pending;
        expect(open).not.toHaveBeenCalled();
    });

    it('does not render a card for an already granted consent', async () => {
        setup({ weeklyAnalysisAcceptedAtUtc: accepted });
        const fixture = TestBed.createComponent(WeeklyAnalysisOfferComponent);
        await fixture.whenStable();
        expect((fixture.nativeElement as HTMLElement).hidden).toBe(true);
    });

    it('blocks dismissal during save and closes with the saved choice', async () => {
        const { dialog, close, choose } = setup({ weeklyAnalysisPushAvailable: false });
        const { vm, fixture } = dialog();
        const pending = vm.advanceAsync();
        fixture.componentInstance['close']();
        expect(close).not.toHaveBeenCalled();
        await pending;
        await vm.advanceAsync();
        expect(choose).toHaveBeenCalledOnce();
        fixture.componentInstance['close']();
        expect(close).toHaveBeenCalledExactlyOnceWith(true);
    });

    it('closes when the owner changes during AI confirmation loading', async () => {
        const { owner, dialog, open, close, choose } = setup({ aiAcceptedAtUtc: null });
        const { vm, fixture } = dialog();
        const pending = vm.advanceAsync();
        owner.set('another');
        fixture.detectChanges();
        await pending;
        expect(close).toHaveBeenCalledWith(false);
        expect(open).not.toHaveBeenCalled();
        expect(choose).not.toHaveBeenCalled();
    });

    it('closes an open child confirmation on destruction', async () => {
        const { dialog, open, choose } = setup({ aiAcceptedAtUtc: null });
        const child = vi.fn();
        open.mockReturnValueOnce({ afterClosed: (): Observable<boolean> => new Subject<boolean>(), close: child });
        const { vm, fixture } = dialog();
        const pending = vm.advanceAsync();
        await vi.waitFor(() => {
            expect(open).toHaveBeenCalledOnce();
        });
        fixture.destroy();
        await pending;
        expect(child).toHaveBeenCalledOnce();
        expect(choose).not.toHaveBeenCalled();
    });
});

describe('Weekly notification setup recovery', () => {
    it('does not subscribe after the owner changes during permission request', async () => {
        const { owner, dialog, subscribe } = setup();
        const { vm } = dialog();
        await vm.advanceAsync();
        const pending = vm.advanceAsync();
        owner.set('other');
        await pending;
        expect(subscribe).not.toHaveBeenCalled();
    });

    it('handles permission support disappearing before the user clicks', async () => {
        const { permission, dialog } = setup();
        permission.mockResolvedValueOnce('unsupported');
        const { vm } = dialog();
        await vm.advanceAsync();
        await vm.advanceAsync();
        expect(vm.outcome()).toBe('unsupported');
    });

    it('allows retry after subscription failure and refuses an unconfirmed preference', async () => {
        const { dialog, subscribe, update } = setup();
        subscribe.mockResolvedValueOnce('failed').mockResolvedValueOnce('already-subscribed');
        update.mockReturnValueOnce(of({ weeklyAnalysisPushEnabled: true, pushNotificationsEnabled: false }));
        const { vm } = dialog();
        await vm.advanceAsync();
        await vm.advanceAsync();
        expect(vm.failed()).toBe(true);
        expect(update).not.toHaveBeenCalled();
        await vm.advanceAsync();
        expect(update).toHaveBeenCalledOnce();
        expect(vm.failed()).toBe(true);
        expect(vm.step()).toBe('push');
    });
});
