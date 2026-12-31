import { getRecordProperty, getStringProperty } from '../../../../../shared/lib/unknown-value.utils';

const accessErrors = new Map([
    ['User.EmailRequired', 'PREMIUM_PAGE.ERROR_EMAIL_REQUIRED'],
    ['Billing.SubscriptionAlreadyActive', 'PREMIUM_PAGE.ERROR_ACTIVE_SUBSCRIPTION'],
    ['Billing.CheckoutAlreadyInProgress', 'PREMIUM_PAGE.ERROR_PENDING_CHECKOUT'],
    ['Billing.TelegramNotLinked', 'PREMIUM_PAGE.OVERVIEW.CHECKOUT_UNAVAILABLE_HINT'],
    ['Billing.ProviderNotConfigured', 'PREMIUM_PAGE.OVERVIEW.CHECKOUT_UNAVAILABLE_HINT'],
]);

export function resolvePremiumErrorMessage(error: unknown, fallbackMessage: string): string {
    // Provider messages are diagnostics; the caller supplies localized, actionable copy.
    const code = getStringProperty(getRecordProperty(error, 'error'), 'error');
    return (code === undefined ? undefined : accessErrors.get(code)) ?? fallbackMessage;
}
