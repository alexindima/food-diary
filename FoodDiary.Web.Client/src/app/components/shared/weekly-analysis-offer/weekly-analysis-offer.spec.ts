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
    public readonly trial = signal(true);
    public readonly health = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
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
    public readonly state;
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
        this.state = state;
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
                        trial: this.trial(),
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
                            const granted = await this.health();
                            if (granted) {
                                state.update(value => ({ ...value, healthAcceptedAtUtc: accepted }));
                            }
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
    it('requests health separately before presenting two unchecked choices', async () => {
        const { dialog, choose, permission, update, open } = setup({ healthAcceptedAtUtc: null, aiAcceptedAtUtc: null });
        const { vm, fixture } = dialog();
        const root = fixture.nativeElement as HTMLElement;
        expect(vm.step()).toBe('health');
        expect(root.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
        await vm.advanceAsync();
        fixture.detectChanges();
        expect(vm.step()).toBe('choices');
        const boxes = root.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
        expect(boxes).toHaveLength(2);
        const ai = boxes.item(0);
        const weekly = boxes.item(1);
        expect(ai.checked).toBe(false);
        expect(weekly.checked).toBe(false);
        expect(weekly.disabled).toBe(true);
        expect(vm.noSelection()).toBe(true);
        ai.click();
        fixture.detectChanges();
        expect(weekly.disabled).toBe(false);
        expect(root.textContent).toContain('WEEKLY_OFFER.TRIAL');
        weekly.click();
        fixture.detectChanges();
        expect(vm.weeklySelected()).toBe(true);
        ai.click();
        fixture.detectChanges();
        expect(weekly.checked).toBe(false);
        expect(weekly.disabled).toBe(true);
        await vm.advanceAsync();
        expect(choose).not.toHaveBeenCalled();
        ai.click();
        fixture.detectChanges();
        weekly.click();
        expect(choose).not.toHaveBeenCalled();
        await vm.advanceAsync();
        expect(open).not.toHaveBeenCalled();
        expect(choose.mock.calls).toEqual([
            [PrivacyConsentPurpose.AiProcessing, true],
            [PrivacyConsentPurpose.WeeklyNutritionAnalysis, true],
        ]);
        expect(vm.step()).toBe('push');
        expect(permission).not.toHaveBeenCalled();
        expect(update).not.toHaveBeenCalled();
    });

    it('offers just the weekly choice if recognition is already allowed', async () => {
        const { dialog, choose } = setup();
        const { vm, fixture } = dialog();
        const inputs = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
        expect(inputs).toHaveLength(1);
        expect(inputs.item(0).checked).toBe(false);
        expect(inputs.item(0).disabled).toBe(false);
        await vm.advanceAsync();
        expect(choose).not.toHaveBeenCalled();
        inputs.item(0).click();
        await vm.advanceAsync();
        expect(choose).toHaveBeenCalledExactlyOnceWith(PrivacyConsentPurpose.WeeklyNutritionAnalysis, true);
    });
});

describe('Saving recognition and analysis choices', () => {
    it('can enable recognition alone without weekly use or push', async () => {
        const { dialog, choose, permission } = setup({ aiAcceptedAtUtc: null });
        const { vm, fixture } = dialog();
        vm.selectAi(true);
        await vm.advanceAsync();
        fixture.detectChanges();
        expect(choose).toHaveBeenCalledExactlyOnceWith(PrivacyConsentPurpose.AiProcessing, true);
        expect(vm.step()).toBe('done');
        expect(vm.title()).toBe('WEEKLY_OFFER.AI_ENABLED');
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('WEEKLY_OFFER.OUTCOME.recognition');
        expect(permission).not.toHaveBeenCalled();
    });

    it('does not send weekly consent if recognition fails', async () => {
        const { dialog, choose } = setup({ aiAcceptedAtUtc: null });
        choose.mockReturnValueOnce(false);
        const { vm } = dialog();
        vm.selectAi(true);
        vm.weeklySelected.set(true);
        await vm.advanceAsync();
        expect(choose).toHaveBeenCalledExactlyOnceWith(PrivacyConsentPurpose.AiProcessing, true);
        expect(vm.failed()).toBe(true);
        expect(vm.step()).toBe('choices');
        expect(vm.needsAi()).toBe(true);
    });

    it('keeps confirmed recognition and retries only the weekly choice on a partial failure', async () => {
        const { dialog, choose, permission, state } = setup({ aiAcceptedAtUtc: null });
        choose
            .mockImplementationOnce(() => {
                state.update(value => ({ ...value, aiAcceptedAtUtc: accepted }));
                return true;
            })
            .mockReturnValueOnce(false);
        const { vm } = dialog();
        vm.selectAi(true);
        vm.weeklySelected.set(true);
        await vm.advanceAsync();
        expect(vm.needsAi()).toBe(false);
        expect(vm.step()).toBe('choices');
        expect(vm.failed()).toBe(true);
        expect(vm.failureMessage()).toBe('WEEKLY_OFFER.WEEKLY_FAILED');
        await vm.advanceAsync();
        expect(choose.mock.calls).toEqual([
            [PrivacyConsentPurpose.AiProcessing, true],
            [PrivacyConsentPurpose.WeeklyNutritionAnalysis, true],
            [PrivacyConsentPurpose.WeeklyNutritionAnalysis, true],
        ]);
        expect(vm.step()).toBe('push');
        expect(permission).not.toHaveBeenCalled();
    });

    it('offers Premium setup once and never grants access automatically', async () => {
        const { offers, open, choose, initial, trial, dialog } = setup({ aiAcceptedAtUtc: null });
        offers.afterPremium('other');
        offers.afterPremium('owner');
        offers.afterPremium('owner');
        await vi.waitFor(() => {
            expect(open).toHaveBeenCalledExactlyOnceWith(
                WeeklyAnalysisOfferDialogComponent,
                expect.objectContaining({ data: { owner: 'owner', currentOwner: offers.owner, trial: false, privacy: initial } }),
            );
        });
        trial.set(false);
        const { vm } = dialog();
        vm.selectAi(true);
        expect(vm.weeklyHint()).toBe('WEEKLY_OFFER.PREMIUM');
        expect(choose).not.toHaveBeenCalled();
    });
});

describe('Weekly review notifications', () => {
    it('requests push only after consent and sends only the two selected preferences', async () => {
        const { dialog, permission, subscribe, update, choose } = setup();
        const { vm } = dialog();
        vm.weeklySelected.set(true);
        await Promise.all([vm.advanceAsync(), vm.advanceAsync()]);
        expect(choose).toHaveBeenCalledOnce();
        await vm.advanceAsync();
        expect(permission).toHaveBeenCalledOnce();
        expect(subscribe).toHaveBeenCalledOnce();
        expect(update).toHaveBeenCalledExactlyOnceWith({ pushNotificationsEnabled: true, weeklyAnalysisPushEnabled: true });
        expect(vm.outcome()).toBe('subscribed');
    });
});

describe('Consent and push boundaries', () => {
    it('stays on the health step when approval is declined', async () => {
        const { dialog, health, choose } = setup({ healthAcceptedAtUtc: null });
        health.mockResolvedValue(false);
        const { vm } = dialog();
        await vm.advanceAsync();
        expect(vm.step()).toBe('health');
        expect(vm.failed()).toBe(false);
        expect(choose).not.toHaveBeenCalled();
    });

    it('dismisses the dialog without saving selected choices or requesting notifications', () => {
        const { dialog, choose, permission, close } = setup({ aiAcceptedAtUtc: null });
        const { vm, fixture } = dialog();
        vm.selectAi(true);
        vm.weeklySelected.set(true);
        fixture.componentInstance['close']();
        expect(close).toHaveBeenCalledExactlyOnceWith(false);
        expect(choose).not.toHaveBeenCalled();
        expect(permission).not.toHaveBeenCalled();
    });

    it('keeps the review on devices without push support', async () => {
        const { dialog, supported, permission } = setup();
        supported.set(false);
        const { vm } = dialog();
        vm.weeklySelected.set(true);
        await vm.advanceAsync();
        expect(vm.saved()).toBe(true);
        expect(vm.step()).toBe('done');
        expect(vm.outcome()).toBe('unsupported');
        expect(permission).not.toHaveBeenCalled();
    });

    it('never offers push if delivery is paused', async () => {
        const { dialog, permission } = setup({ weeklyAnalysisPushAvailable: false });
        const { vm } = dialog();
        vm.weeklySelected.set(true);
        await vm.advanceAsync();
        expect(vm.step()).toBe('done');
        expect(permission).not.toHaveBeenCalled();
    });

    it('keeps the review after permission denial', async () => {
        const { dialog, permission, subscribe, update } = setup();
        const { vm } = dialog();
        vm.weeklySelected.set(true);
        permission.mockResolvedValueOnce('denied');
        await vm.advanceAsync();
        await vm.advanceAsync();
        expect(vm.saved()).toBe(true);
        expect(vm.outcome()).toBe('blocked');
        expect(subscribe).not.toHaveBeenCalled();
        expect(update).not.toHaveBeenCalled();
    });
});

describe('Resuming notification setup', () => {
    it('retries a preference failure without resubmitting consent', async () => {
        const { dialog, update, choose } = setup();
        update.mockReturnValueOnce(throwError(() => new Error('offline')));
        const { vm } = dialog();
        vm.weeklySelected.set(true);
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
        vm.weeklySelected.set(true);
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
        vm.weeklySelected.set(true);
        const pending = vm.advanceAsync();
        fixture.componentInstance['close']();
        expect(close).not.toHaveBeenCalled();
        await pending;
        await vm.advanceAsync();
        expect(choose).toHaveBeenCalledOnce();
        fixture.componentInstance['close']();
        expect(close).toHaveBeenCalledExactlyOnceWith(true);
    });

    it('closes on account change and never grants weekly access to another owner', async () => {
        const { owner, dialog, close, choose } = setup({ aiAcceptedAtUtc: null });
        const { vm, fixture } = dialog();
        vm.selectAi(true);
        vm.weeklySelected.set(true);
        const pending = vm.advanceAsync();
        owner.set('another');
        fixture.detectChanges();
        await pending;
        expect(close).toHaveBeenCalledWith(false);
        expect(choose).toHaveBeenCalledExactlyOnceWith(PrivacyConsentPurpose.AiProcessing, true);
    });

    it('does not continue with weekly analysis after the dialog is destroyed', async () => {
        const { dialog, choose } = setup({ aiAcceptedAtUtc: null });
        const { vm, fixture } = dialog();
        vm.selectAi(true);
        vm.weeklySelected.set(true);
        const pending = vm.advanceAsync();
        fixture.destroy();
        await pending;
        expect(choose).toHaveBeenCalledExactlyOnceWith(PrivacyConsentPurpose.AiProcessing, true);
    });
});

describe('Weekly notification setup recovery', () => {
    it('does not subscribe after the owner changes during permission request', async () => {
        const { owner, dialog, subscribe } = setup();
        const { vm } = dialog();
        vm.weeklySelected.set(true);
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
        vm.weeklySelected.set(true);
        await vm.advanceAsync();
        await vm.advanceAsync();
        expect(vm.outcome()).toBe('unsupported');
    });

    it('allows retry after subscription failure and refuses an unconfirmed preference', async () => {
        const { dialog, subscribe, update } = setup();
        subscribe.mockResolvedValueOnce('failed').mockResolvedValueOnce('already-subscribed');
        update.mockReturnValueOnce(of({ weeklyAnalysisPushEnabled: true, pushNotificationsEnabled: false }));
        const { vm } = dialog();
        vm.weeklySelected.set(true);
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
