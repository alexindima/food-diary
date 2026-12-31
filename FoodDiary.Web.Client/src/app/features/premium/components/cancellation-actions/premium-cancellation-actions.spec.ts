import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import type { BillingOverview } from '../../../../shared/models/billing.models';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { PremiumBillingFacade } from '../../lib/premium-billing.facade';
import type { CancellationConfirmation, CancellationFeedback } from '../../models/cancellation.models';
import { PremiumCancellationActionsComponent } from './premium-cancellation-actions';

const readOverview = vi.fn<PremiumBillingFacade['getOverview']>();
const cancel = vi.fn<PremiumBillingFacade['cancelSubscription']>();
const feedback = vi.fn<PremiumBillingFacade['submitCancellationFeedback']>();
const getUserId = vi.fn<AuthService['getUserId']>();
const refreshSession = vi.fn<AuthService['refreshSession']>();
const toast = { success: vi.fn(), info: vi.fn(), error: vi.fn() };
const scrollIntoViewDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
const overview: BillingOverview = {
    isPremium: true,
    subscriptionStatus: 'active',
    plan: 'monthly',
    subscriptionProvider: 'Paddle',
    currentPeriodStartUtc: '2026-11-01T10:00:00Z',
    currentPeriodEndUtc: '2026-12-01T10:00:00Z',
    nextBillingAttemptUtc: '2026-12-01T10:00:00Z',
    cancelAtPeriodEnd: false,
    renewalEnabled: true,
    manageBillingAvailable: true,
    cancellationAvailable: true,
    agreementVersion: 'displayed-version',
    premiumTrialStartUtc: null,
    premiumTrialEndUtc: null,
    premiumTrialActive: false,
    premiumTrialUsed: true,
    canStartPremiumTrial: false,
    provider: 'Paddle',
    paddleClientToken: null,
    availableProviders: ['Paddle'],
};
const confirmed: CancellationConfirmation = {
    cancellationId: entityId<'billing-cancellation'>('owned-cancellation'),
    overview: {
        ...overview,
        cancellationAvailable: false,
        agreementVersion: null,
        cancelAtPeriodEnd: true,
        renewalEnabled: false,
        nextBillingAttemptUtc: null,
    },
};

beforeEach(() => {
    vi.resetAllMocks();
    if (scrollIntoViewDescriptor === undefined) {
        Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
    }
    vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({ matches: false })),
    );
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            {
                provide: PremiumBillingFacade,
                useValue: { getOverview: readOverview, cancelSubscription: cancel, submitCancellationFeedback: feedback },
            },
            { provide: FdUiToastService, useValue: toast },
            { provide: AuthService, useValue: { getUserId, refreshSession } },
        ],
    });
    cancel.mockReturnValue(of(confirmed));
    getUserId.mockReturnValue('owner');
    refreshSession.mockReturnValue(of(true));
    feedback.mockReturnValue(of(undefined));
});

afterEach(() => {
    vi.unstubAllGlobals();
    if (scrollIntoViewDescriptor === undefined) {
        Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
});

async function setupAsync(currentOverview = overview): Promise<{
    fixture: ComponentFixture<PremiumCancellationActionsComponent>;
    changed: ReturnType<typeof vi.fn>;
    action: HTMLButtonElement;
}> {
    const fixture = TestBed.createComponent(PremiumCancellationActionsComponent);
    fixture.componentRef.setInput('overview', currentOverview);
    const changed = vi.fn();
    fixture.componentInstance.overviewChanged.subscribe(changed);
    await fixture.whenStable();
    return { fixture, changed, action: findButton('ACTION', fixture.nativeElement as HTMLElement) };
}

async function openDialogAsync(
    action: HTMLButtonElement,
    fixture: ComponentFixture<PremiumCancellationActionsComponent>,
): Promise<HTMLElement> {
    await waitForAvailableActionAsync(action, fixture);
    action.click();
    await stabilizeAsync(fixture);
    const dialog = document.body.querySelector<HTMLElement>('fd-premium-cancel-dialog');
    if (dialog === null) {
        throw new Error('The cancellation dialog is missing.');
    }
    return dialog;
}

async function waitForAvailableActionAsync(
    action: HTMLButtonElement,
    fixture: ComponentFixture<PremiumCancellationActionsComponent>,
): Promise<void> {
    await vi.waitFor(() => {
        fixture.detectChanges();
        expect(action.disabled).toBe(false);
    });
}

async function stabilizeAsync(fixture: ComponentFixture<PremiumCancellationActionsComponent>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

function findButton(key: string, region: HTMLElement): HTMLButtonElement {
    const found = [...region.querySelectorAll('button')].find(button =>
        button.textContent.trim().endsWith(`PREMIUM_PAGE.CANCELLATION.${key}`),
    );
    if (found === undefined) {
        throw new Error(`Missing the cancellation button ${key}.`);
    }
    return found;
}

function enterComment(dialog: HTMLElement, comment: string): void {
    const textarea = dialog.querySelector('textarea');
    if (textarea === null) {
        throw new Error('The optional comments field is missing.');
    }
    textarea.value = comment;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

async function selectReasonAsync(
    dialog: HTMLElement,
    fixture: ComponentFixture<PremiumCancellationActionsComponent>,
    reasonCode: string,
): Promise<void> {
    const reason = dialog.querySelector<HTMLButtonElement>('button[aria-haspopup="listbox"]');
    if (reason === null) {
        throw new Error('The optional cancellation reason control is missing.');
    }
    reason.click();
    await stabilizeAsync(fixture);
    findButton(`REASONS.${reasonCode}`, document.body).click();
}

describe('Premium cancellation', () => {
    it('cancels with the survey skipped and sends no feedback request', async () => {
        const { fixture, changed, action } = await setupAsync();
        const dialog = await openDialogAsync(action, fixture);
        expect(dialog.textContent).toContain('PREMIUM_PAGE.CANCELLATION.PAID_MESSAGE');
        const confirm = findButton('CONFIRM', dialog);
        confirm.click();
        confirm.click();
        await stabilizeAsync(fixture);
        expect(cancel).toHaveBeenCalledExactlyOnceWith('displayed-version');
        expect(feedback).not.toHaveBeenCalled();
        expect(changed).toHaveBeenCalledWith(confirmed.overview);
        expect(toast.success).toHaveBeenCalledOnce();
    });

    it('publishes confirmed cancellation before a feedback failure and preserves success', async () => {
        const draft = { reasonCode: 'too_expensive', comment: 'Price' } satisfies CancellationFeedback;
        feedback.mockReturnValue(throwError(() => new Error('Feedback unavailable')));
        const { fixture, changed, action } = await setupAsync();
        const dialog = await openDialogAsync(action, fixture);
        await selectReasonAsync(dialog, fixture, draft.reasonCode);
        enterComment(dialog, '  Price  ');
        await stabilizeAsync(fixture);
        findButton('CONFIRM', dialog).click();
        await stabilizeAsync(fixture);
        expect(changed).toHaveBeenCalledWith(confirmed.overview);
        expect(feedback).toHaveBeenCalledWith(confirmed.cancellationId, draft);
        expect(changed.mock.invocationCallOrder[0]).toBeLessThan(feedback.mock.invocationCallOrder[0] ?? Infinity);
        expect(toast.success).toHaveBeenCalledOnce();
        expect(toast.info).toHaveBeenCalledWith('PREMIUM_PAGE.CANCELLATION.FEEDBACK_ERROR');
        expect(toast.error).not.toHaveBeenCalled();
    });

    it('lets confirmation complete while the optional feedback request is still pending', async () => {
        const pendingFeedback = new Subject<unknown>();
        feedback.mockReturnValue(pendingFeedback);
        const { fixture, changed, action } = await setupAsync();
        const dialog = await openDialogAsync(action, fixture);
        enterComment(dialog, 'Optional comment');
        await stabilizeAsync(fixture);
        findButton('CONFIRM', dialog).click();
        await stabilizeAsync(fixture);
        expect(changed).toHaveBeenCalledWith(confirmed.overview);
        await waitForAvailableActionAsync(action, fixture);
        expect(pendingFeedback.observed).toBe(true);
        pendingFeedback.complete();
    });

    it('does nothing when confirmation is dismissed', async () => {
        const { fixture, action } = await setupAsync();
        const dialog = await openDialogAsync(action, fixture);
        findButton('KEEP', dialog).click();
        await stabilizeAsync(fixture);
        expect(dialog.isConnected).toBe(false);
        expect(cancel).not.toHaveBeenCalled();
        expect(feedback).not.toHaveBeenCalled();
    });
});

describe('Premium cancellation recovery', () => {
    it.each([
        new HttpErrorResponse({ status: 0 }),
        new HttpErrorResponse({ status: HttpStatusCode.RequestTimeout }),
        new HttpErrorResponse({ status: HttpStatusCode.ServiceUnavailable }),
        new Error('Request timed out'),
    ])('reads the saved state once when the cancellation response is lost (%s)', async error => {
        cancel.mockReturnValueOnce(throwError(() => error));
        readOverview.mockReturnValueOnce(of(confirmed.overview));
        const { fixture, changed, action } = await setupAsync();
        const dialog = await openDialogAsync(action, fixture);
        enterComment(dialog, 'Optional feedback');
        await stabilizeAsync(fixture);
        findButton('CONFIRM', dialog).click();
        await stabilizeAsync(fixture);
        await waitForAvailableActionAsync(action, fixture);

        expect(cancel).toHaveBeenCalledExactlyOnceWith('displayed-version');
        expect(readOverview).toHaveBeenCalledOnce();
        expect(changed).toHaveBeenCalledExactlyOnceWith(confirmed.overview);
        expect(feedback).not.toHaveBeenCalled();
        expect(toast.success).not.toHaveBeenCalled();
        expect(toast.error).not.toHaveBeenCalled();
        expect(toast.info).toHaveBeenCalledExactlyOnceWith('PREMIUM_PAGE.CANCELLATION.RECHECKED', { key: 'premium-cancellation-result' });
    });

    it('refreshes session access if the new overview shows immediate cancellation', async () => {
        cancel.mockReturnValueOnce(throwError(() => new Error('Request timed out')));
        const ended = { ...confirmed.overview, isPremium: false, subscriptionStatus: 'canceled', cancelAtPeriodEnd: false };
        readOverview.mockReturnValueOnce(of(ended));
        const { fixture, changed, action } = await setupAsync();
        findButton('CONFIRM', await openDialogAsync(action, fixture)).click();
        await waitForAvailableActionAsync(action, fixture);
        expect(changed).toHaveBeenCalledExactlyOnceWith(ended);
        expect(refreshSession).toHaveBeenCalledOnce();
        expect(toast.info).toHaveBeenCalledOnce();
        expect(toast.success).not.toHaveBeenCalled();
    });

    it('keeps a replacement agreement actionable after a lost response', async () => {
        const replacement = { ...overview, agreementVersion: 'new-version' };
        cancel.mockReturnValueOnce(throwError(() => new Error('Request timed out')));
        readOverview.mockReturnValueOnce(of(replacement));
        const { fixture, changed, action } = await setupAsync();
        findButton('CONFIRM', await openDialogAsync(action, fixture)).click();
        await waitForAvailableActionAsync(action, fixture);
        expect(cancel).toHaveBeenCalledExactlyOnceWith('displayed-version');
        expect(changed).toHaveBeenCalledExactlyOnceWith(replacement);
        expect(toast.error).toHaveBeenCalledOnce();
        expect(toast.success).not.toHaveBeenCalled();
        expect(toast.info).not.toHaveBeenCalled();
    });

    it('skips a follow-up read after an explicit rejection', async () => {
        cancel.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Forbidden })));
        const { fixture, changed, action } = await setupAsync();
        findButton('CONFIRM', await openDialogAsync(action, fixture)).click();
        await waitForAvailableActionAsync(action, fixture);
        expect(readOverview).not.toHaveBeenCalled();
        expect(changed).not.toHaveBeenCalled();
        expect(toast.error).toHaveBeenCalledOnce();
    });
});

describe('Cancellation during navigation and account changes', () => {
    it('ignores the original action when the signed-in account has gone away', async () => {
        const { fixture, action } = await setupAsync();
        getUserId.mockReturnValue(null);
        action.click();
        await stabilizeAsync(fixture);
        expect(document.querySelector('fd-premium-cancel-dialog')).toBeNull();
        expect(cancel).not.toHaveBeenCalled();
    });

    it('dismisses management on navigation without starting cancellation', async () => {
        const { fixture, action } = await setupAsync();
        fixture.componentRef.setInput('management', true);
        fixture.detectChanges();
        action.click();
        await stabilizeAsync(fixture);
        const dialog = document.querySelector('fd-premium-manage-dialog');
        expect(dialog).toBeInstanceOf(HTMLElement);
        fixture.destroy();
        await vi.waitFor(() => {
            expect(dialog?.isConnected).toBe(false);
        });
        expect(cancel).not.toHaveBeenCalled();
        expect(document.querySelector('fd-premium-cancel-dialog')).toBeNull();
    });

    it.each(['accepted', 'failed'] as const)('ignores a late %s cancellation after switching accounts', async result => {
        const pending = new Subject<CancellationConfirmation>();
        cancel.mockReturnValueOnce(pending);
        const { fixture, action, changed } = await setupAsync();
        const dialog = await openDialogAsync(action, fixture);
        enterComment(dialog, 'Optional feedback');
        findButton('CONFIRM', dialog).click();
        await stabilizeAsync(fixture);
        expect(pending.observed).toBe(true);
        getUserId.mockReturnValue('other-owner');
        if (result === 'accepted') {
            pending.next(confirmed);
        } else {
            pending.error(new Error('Unavailable'));
        }
        await waitForAvailableActionAsync(action, fixture);
        expect(changed).not.toHaveBeenCalled();
        expect(refreshSession).not.toHaveBeenCalled();
        expect(feedback).not.toHaveBeenCalled();
        expect(readOverview).not.toHaveBeenCalled();
        expect(toast.success).not.toHaveBeenCalled();
        expect(toast.error).not.toHaveBeenCalled();
    });

    it('does not surface reconciliation failures after leaving the page', async () => {
        const pending = new Subject<BillingOverview>();
        cancel.mockReturnValueOnce(throwError(() => new Error('Offline')));
        readOverview.mockReturnValueOnce(pending);
        const { fixture, action } = await setupAsync();
        await waitForAvailableActionAsync(action, fixture);
        const cancellation = fixture.componentInstance['cancelAsync']();
        await stabilizeAsync(fixture);
        findButton('CONFIRM', document.body).click();
        await stabilizeAsync(fixture);
        expect(pending.observed).toBe(true);
        fixture.destroy();
        expect(pending.observed).toBe(false);
        await cancellation;
        expect(toast.error).not.toHaveBeenCalled();
    });
});

describe('Premium cancellation ownership', () => {
    it('does not submit an old confirmation after an account change', async () => {
        const { fixture, action } = await setupAsync();
        const dialog = await openDialogAsync(action, fixture);
        getUserId.mockReturnValue('someone-else');
        findButton('CONFIRM', dialog).click();
        await stabilizeAsync(fixture);
        expect(cancel).not.toHaveBeenCalled();
        expect(readOverview).not.toHaveBeenCalled();
    });

    it.each(['owner', 'agreement'])('ignores a late status read after a change of %s', async change => {
        cancel.mockReturnValueOnce(throwError(() => new Error('Request timed out')));
        const pending = new Subject<BillingOverview>();
        readOverview.mockReturnValueOnce(pending);
        const { fixture, changed, action } = await setupAsync();
        findButton('CONFIRM', await openDialogAsync(action, fixture)).click();
        await stabilizeAsync(fixture);
        expect(readOverview).toHaveBeenCalledOnce();
        if (change === 'owner') {
            getUserId.mockReturnValue('someone-else');
        } else {
            fixture.componentRef.setInput('overview', { ...overview, agreementVersion: 'new-version' });
        }
        pending.next(confirmed.overview);
        await waitForAvailableActionAsync(action, fixture);
        expect(changed).not.toHaveBeenCalled();
        expect(refreshSession).not.toHaveBeenCalled();
        expect(toast.info).not.toHaveBeenCalled();
        expect(toast.error).not.toHaveBeenCalled();
    });
});

describe('Premium cancellation conflicts and errors', () => {
    it('leaves the agreement unchanged if refreshing after a stale confirmation fails', async () => {
        cancel.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict })));
        readOverview.mockReturnValueOnce(throwError(() => new Error('Offline')));
        const { fixture, changed, action } = await setupAsync();
        const dialog = await openDialogAsync(action, fixture);

        findButton('CONFIRM', dialog).click();
        await stabilizeAsync(fixture);
        await waitForAvailableActionAsync(action, fixture);

        expect(cancel).toHaveBeenCalledExactlyOnceWith('displayed-version');
        expect(readOverview).toHaveBeenCalledOnce();
        expect(changed).not.toHaveBeenCalled();
        expect(feedback).not.toHaveBeenCalled();
        expect(toast.error).toHaveBeenCalledExactlyOnceWith('PREMIUM_PAGE.CANCELLATION.ERROR', { key: 'premium-cancellation-result' });
    });

    it('does not confirm a replacement agreement when the displayed overview changes during the dialog', async () => {
        const { fixture, action } = await setupAsync();
        const dialog = await openDialogAsync(action, fixture);
        fixture.componentRef.setInput('overview', { ...overview, agreementVersion: 'replacement' });
        await stabilizeAsync(fixture);
        findButton('CONFIRM', dialog).click();
        await stabilizeAsync(fixture);
        expect(cancel).not.toHaveBeenCalled();
        expect(toast.error).toHaveBeenCalledOnce();
    });

    it('refreshes the overview after a stale confirmation without automatically canceling the replacement', async () => {
        const replacement = { ...overview, agreementVersion: 'replacement' };
        cancel.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict })));
        readOverview.mockReturnValue(of(replacement));
        const { fixture, changed, action } = await setupAsync();
        const dialog = await openDialogAsync(action, fixture);
        findButton('CONFIRM', dialog).click();
        await stabilizeAsync(fixture);
        await waitForAvailableActionAsync(action, fixture);
        expect(cancel).toHaveBeenCalledExactlyOnceWith('displayed-version');
        expect(readOverview).toHaveBeenCalledOnce();
        expect(changed).toHaveBeenCalledExactlyOnceWith(replacement);
        expect(feedback).not.toHaveBeenCalled();
        expect(toast.success).not.toHaveBeenCalled();
        expect(toast.error).toHaveBeenCalledOnce();
    });

    it('does not claim success or save feedback on failure and lets the user retry', async () => {
        cancel.mockReturnValueOnce(throwError(() => new Error('Paddle unavailable')));
        readOverview.mockReturnValueOnce(throwError(() => new Error('Offline')));
        const { fixture, changed, action } = await setupAsync();
        const dialog = await openDialogAsync(action, fixture);
        enterComment(dialog, 'Reason for leaving');
        await stabilizeAsync(fixture);
        findButton('CONFIRM', dialog).click();
        await waitForAvailableActionAsync(action, fixture);
        expect(readOverview).toHaveBeenCalledOnce();
        expect(changed).not.toHaveBeenCalled();
        expect(feedback).not.toHaveBeenCalled();
        expect(toast.success).not.toHaveBeenCalled();
        expect(toast.error).toHaveBeenCalledOnce();

        const retry = await openDialogAsync(action, fixture);
        findButton('CONFIRM', retry).click();
        await stabilizeAsync(fixture);
        expect(cancel).toHaveBeenCalledTimes(2);
        const resultToast = { key: 'premium-cancellation-result' };
        expect(toast.error).toHaveBeenCalledExactlyOnceWith('PREMIUM_PAGE.CANCELLATION.ERROR', resultToast);
        expect(toast.success).toHaveBeenCalledExactlyOnceWith('PREMIUM_PAGE.CANCELLATION.SUCCESS', resultToast);
        expect(changed).toHaveBeenCalledExactlyOnceWith(confirmed.overview);
        fixture.componentRef.setInput('overview', confirmed.overview);
        await stabilizeAsync(fixture);
        expect(action.isConnected).toBe(false);
    });
});

describe('Premium cancellation terms', () => {
    it.each([
        { provider: 'Paddle', currentPeriodEndUtc: overview.currentPeriodEndUtc, message: 'IMMEDIATE_MESSAGE' },
        { provider: 'TelegramStars', currentPeriodEndUtc: null, message: 'PERIOD_MESSAGE' },
    ] as const)('shows the provider-specific cancellation terms for $provider', async ({ provider, currentPeriodEndUtc, message }) => {
        const { fixture, action } = await setupAsync({
            ...overview,
            subscriptionProvider: provider,
            subscriptionStatus: 'past_due',
            currentPeriodEndUtc,
        });
        const dialog = await openDialogAsync(action, fixture);
        expect(dialog.textContent).toContain(`PREMIUM_PAGE.CANCELLATION.${message}`);
        findButton('KEEP', dialog).click();
        await stabilizeAsync(fixture);
        expect(cancel).not.toHaveBeenCalled();
    });
});
