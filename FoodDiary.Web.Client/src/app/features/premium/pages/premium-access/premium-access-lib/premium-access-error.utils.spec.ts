import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';

import { resolvePremiumErrorMessage } from './premium-access-error.utils';

describe('resolvePremiumErrorMessage', () => {
    it.each([
        ['User.EmailRequired', 'ERROR_EMAIL_REQUIRED'],
        ['Billing.CheckoutAlreadyInProgress', 'ERROR_PENDING_CHECKOUT'],
        ['Billing.SubscriptionAlreadyActive', 'ERROR_ACTIVE_SUBSCRIPTION'],
    ])('maps the actionable error %s without exposing provider diagnostics', (code, key) => {
        const error = new HttpErrorResponse({ error: { error: code, message: 'provider error' } });
        expect(resolvePremiumErrorMessage(error, 'fallback')).toBe(`PREMIUM_PAGE.${key}`);
    });

    it('uses localized copy instead of an unlocalized provider message', () => {
        const error = new HttpErrorResponse({
            status: 400,
            error: { message: ' Checkout failed ' },
        });

        expect(resolvePremiumErrorMessage(error, 'fallback')).toBe('fallback');
    });

    it('does not expose a raw provider response', () => {
        const error = new HttpErrorResponse({
            status: 400,
            error: ' Portal failed ',
        });

        expect(resolvePremiumErrorMessage(error, 'fallback')).toBe('fallback');
    });

    it('keeps technical errors out of user copy', () => {
        expect(resolvePremiumErrorMessage(new Error('Missing URL'), 'fallback')).toBe('fallback');
        expect(resolvePremiumErrorMessage(new Error(' '), 'fallback')).toBe('fallback');
        expect(resolvePremiumErrorMessage({}, 'fallback')).toBe('fallback');
    });
});
