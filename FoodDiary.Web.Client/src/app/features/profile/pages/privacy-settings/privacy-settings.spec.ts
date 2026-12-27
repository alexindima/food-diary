import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of } from 'rxjs';
import { assert, beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AiConsentDialogComponent } from '../../../../components/shared/ai-consent-dialog/ai-consent-dialog';
import type { UserPrivacyState } from '../../../../shared/api/user.service';
import { MARKETING_ATTRIBUTION_ENABLED } from '../../../../shared/marketing/marketing-attribution-enabled';
import { MarketingConsentService } from '../../../../shared/marketing/marketing-consent.service';
import { PrivacyConsentFacade } from '../../../../shared/privacy/privacy-consent.facade';
import { PRIVACY_NOTICE_VERSION } from '../../../../shared/privacy/privacy-notice-version';
import { CyclePrivacyFacade } from '../../../cycle-tracking/contracts/cycle-privacy';
import { AccountDeletionOfferComponent } from '../../components/account-deletion-offer/account-deletion-offer';
import { AccountDeletionFacade } from '../../lib/account-deletion.facade';
import { PrivacySettingsComponent } from './privacy-settings';

const state = signal<UserPrivacyState>({
    noticeVersion: PRIVACY_NOTICE_VERSION,
    healthAcceptedAtUtc: '2026-11-02T10:00:00Z',
    healthDeclinedAtUtc: null,
    aiAcceptedAtUtc: null,
    marketingAcceptedAtUtc: null,
});
const privacy = {
    state,
    busy: signal(false),
    actionFailed: signal(false),
    loadFailed: signal(false),
    needsReload: signal(false),
    loadAsync: vi.fn(),
    chooseAsync: vi.fn(),
    downloadAsync: vi.fn(),
    ensureHealthConsentAsync: vi.fn(),
};
const deletion = { busy: signal(false), failed: signal(false), confirmAsync: vi.fn() };
const cycle = { profile: signal(null), loading: signal(false), failed: signal(false), busy: signal(false), retry: vi.fn() };
const dialogs = { open: vi.fn() };
const marketing = {
    currentDecision: signal<{ allowed: boolean } | null>(null),
    accountSyncFailed: signal(false),
    decide: vi.fn(),
};
let fixture: ComponentFixture<PrivacySettingsComponent>;

async function setupAsync(marketingAttributionEnabled = true): Promise<void> {
    vi.resetAllMocks();
    state.update(value => ({
        ...value,
        healthAcceptedAtUtc: '2026-11-02T10:00:00Z',
        healthDeclinedAtUtc: null,
        aiAcceptedAtUtc: null,
        marketingAcceptedAtUtc: null,
    }));
    privacy.loadAsync.mockResolvedValue(state());
    privacy.actionFailed.set(false);
    privacy.loadFailed.set(false);
    privacy.needsReload.set(false);
    privacy.chooseAsync.mockResolvedValue(true);
    marketing.currentDecision.set(null);
    marketing.accountSyncFailed.set(false);
    cycle.failed.set(false);
    await TestBed.configureTestingModule({
        imports: [PrivacySettingsComponent],
        providers: [
            provideRouter([]),
            provideTranslateTesting(),
            { provide: FdUiDialogService, useValue: dialogs },
            { provide: MARKETING_ATTRIBUTION_ENABLED, useValue: marketingAttributionEnabled },
            { provide: PrivacyConsentFacade, useValue: privacy },
            { provide: MarketingConsentService, useValue: marketing },
        ],
    })
        .overrideComponent(PrivacySettingsComponent, {
            set: { providers: [{ provide: CyclePrivacyFacade, useValue: cycle }] },
        })
        .overrideComponent(AccountDeletionOfferComponent, {
            set: { providers: [{ provide: AccountDeletionFacade, useValue: deletion }] },
        })
        .compileComponents();
    fixture = TestBed.createComponent(PrivacySettingsComponent);
    fixture.detectChanges();
}

describe('PrivacySettingsComponent marketing choices', () => {
    beforeEach(async () => setupAsync());

    it('allows marketing after a previous refusal using the existing device and account synchronization entrypoint', () => {
        marketing.currentDecision.set({ allowed: false });
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('MARKETING_CONSENT.DEVICE_DECLINED');
        click('MARKETING_CONSENT.ALLOW');
        expect(marketing.decide).toHaveBeenCalledExactlyOnceWith(true);
    });

    it('withdraws marketing without changing health consent', () => {
        marketing.currentDecision.set({ allowed: true });
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('MARKETING_CONSENT.DEVICE_ALLOWED');
        click('MARKETING_CONSENT.REJECT');
        expect(marketing.decide).toHaveBeenCalledExactlyOnceWith(false);
        expect(privacy.chooseAsync).not.toHaveBeenCalled();
    });

    it('keeps the account sync failure visible with both choices available for retry', () => {
        marketing.accountSyncFailed.set(true);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.textContent).toContain('MARKETING_CONSENT.SYNC_ERROR');
        expect(Array.from(root.querySelectorAll('button')).some(button => button.textContent.includes('MARKETING_CONSENT.ALLOW'))).toBe(
            true,
        );
    });
});

it.each([true, false])('only saves AI consent after explicit confirmation (%s)', async accepted => {
    await setupAsync();
    dialogs.open.mockReturnValue({ afterClosed: () => of(accepted) });

    click('PRIVACY_CHOICES.REVIEW');
    await fixture.whenStable();

    expect(dialogs.open).toHaveBeenCalledWith(AiConsentDialogComponent, { size: 'lg' });
    if (accepted) {
        expect(privacy.chooseAsync).toHaveBeenCalledExactlyOnceWith(2, true);
    } else {
        expect(privacy.chooseAsync).not.toHaveBeenCalled();
    }
});

it('allows withdrawal of existing marketing consent while the feature is disabled', async () => {
    await setupAsync(false);
    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent).not.toContain('MARKETING_CONSENT.TITLE');

    state.update(value => ({ ...value, marketingAcceptedAtUtc: '2026-11-02T10:00:00Z' }));
    fixture.detectChanges();

    expect(root.textContent).not.toContain('MARKETING_CONSENT.ALLOW');
    click('MARKETING_CONSENT.REJECT');
    expect(marketing.decide).toHaveBeenCalledExactlyOnceWith(false);
});

it('offers a retry for the cycle profile without blocking account actions', async () => {
    await setupAsync();
    cycle.failed.set(true);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const toasts = TestBed.inject(FdUiToastService);
    const [toast] = toasts.toasts();
    assert.isDefined(toast);
    expect(toast).toMatchObject({ message: 'PRIVACY_CHOICES.CYCLE_LOAD_ERROR', action: 'ERRORS.RETRY', duration: 0 });
    expect(root.textContent).not.toContain('PRIVACY_CHOICES.CYCLE_LOAD_ERROR');
    expect(root.querySelector('fd-privacy-cycle-data')).toBeNull();
    toasts.triggerAction(toast.id);
    expect(cycle.retry).toHaveBeenCalledOnce();
    expect(privacy.loadAsync).toHaveBeenCalledOnce();
    click('PRIVACY_CHOICES.DOWNLOAD');
    expect(privacy.downloadAsync).toHaveBeenCalledOnce();
    await fixture.whenStable();
});

it('updates one retry toast for staggered failures and dismisses only its own toast on navigation', async () => {
    await setupAsync();
    const toasts = TestBed.inject(FdUiToastService);
    cycle.failed.set(true);
    fixture.detectChanges();
    const [toast] = toasts.toasts();
    assert.isDefined(toast);
    privacy.loadFailed.set(true);
    fixture.detectChanges();
    expect(toasts.toasts()).toMatchObject([{ id: toast.id, message: 'PRIVACY_CHOICES.LOAD_ERROR' }]);
    toasts.info('Unrelated');
    fixture.destroy();
    toasts.triggerAction(toast.id);
    expect(cycle.retry).not.toHaveBeenCalled();
    expect(privacy.loadAsync).toHaveBeenCalledOnce();
    expect(toasts.toasts().filter(item => !item.leaving)).toMatchObject([{ message: 'Unrelated' }]);
});

it('keeps the notice version warning visible instead of a generic action error', async () => {
    await setupAsync();
    privacy.needsReload.set(true);
    privacy.actionFailed.set(true);
    fixture.detectChanges();
    expect(TestBed.inject(FdUiToastService).toasts()).toMatchObject([
        { message: 'PRIVACY_CHOICES.RELOAD', appearance: 'warning', duration: 0 },
    ]);
});

it('shows the two consent choices independently and keeps data actions available', async () => {
    await setupAsync();
    const root = fixture.nativeElement as HTMLElement;
    const [health, ai] = Array.from(root.querySelectorAll('.privacy-settings__choices fd-privacy-consent-row'));
    assert.isDefined(health);
    assert.isDefined(ai);
    expect(health.textContent).toContain('PRIVACY_CHOICES.HEALTH_ALLOWED');
    expect(ai.textContent).toContain('PRIVACY_CHOICES.AI_OPTIONAL');
    expect(root.textContent).toContain('PRIVACY_CHOICES.DELETE_ACCOUNT');
    expect(root.textContent).toContain('PRIVACY_CHOICES.DOWNLOAD');

    state.update(value => ({ ...value, healthAcceptedAtUtc: null, aiAcceptedAtUtc: '2026-11-02T11:00:00Z' }));
    fixture.detectChanges();

    expect(health.textContent).toContain('PRIVACY_CHOICES.HEALTH_REQUIRED');
    expect(ai.textContent).toContain('PRIVACY_CHOICES.AI_ALLOWED');
});

function click(label: string): void {
    const buttons = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button'));
    const button = buttons.find(value => value.textContent.includes(label));
    assert.isDefined(button, label);
    const row = button.closest('details');
    if (row !== null && !row.open) {
        row.open = true;
    }
    button.click();
    fixture.detectChanges();
}

describe('PrivacySettingsComponent health withdrawal', () => {
    beforeEach(async () => setupAsync());

    it('offers a copy and full account deletion after withdrawal without deleting automatically', async () => {
        dialogs.open.mockReturnValue({ afterClosed: () => of(true) });
        expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('PRIVACY_CHOICES.DELETE_OFFER_TITLE');
        click('PRIVACY_CHOICES.WITHDRAW');
        await fixture.whenStable();
        expect(privacy.chooseAsync).toHaveBeenCalledWith(1, false);
        state.update(value => ({ ...value, healthAcceptedAtUtc: null, healthDeclinedAtUtc: '2026-11-02T11:00:00Z' }));
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('PRIVACY_CHOICES.DELETE_OFFER_TITLE');
        expect(deletion.confirmAsync).not.toHaveBeenCalled();
        click('PRIVACY_CHOICES.DOWNLOAD');
        expect(privacy.downloadAsync).toHaveBeenCalledOnce();
        await fixture.whenStable();
        fixture.detectChanges();
        click('PRIVACY_CHOICES.DELETE_ACCOUNT');
        expect(deletion.confirmAsync).toHaveBeenCalledOnce();
        expect(privacy.chooseAsync).toHaveBeenCalledExactlyOnceWith(1, false);
    });

    it('retains the deletion offer when reopening settings after a previous refusal', () => {
        state.update(value => ({ ...value, healthAcceptedAtUtc: null, healthDeclinedAtUtc: '2026-11-02T11:00:00Z' }));
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('PRIVACY_CHOICES.DELETE_OFFER_TITLE');
        expect(deletion.confirmAsync).not.toHaveBeenCalled();
    });
});

it('retries a failed privacy read without reloading available cycle settings', async () => {
    await setupAsync();
    privacy.loadFailed.set(true);
    fixture.detectChanges();
    const toasts = TestBed.inject(FdUiToastService);
    const [toast] = toasts.toasts();
    assert.isDefined(toast);
    toasts.triggerAction(toast.id);
    expect(privacy.loadAsync).toHaveBeenCalledTimes(2);
    expect(cycle.retry).not.toHaveBeenCalled();
});
