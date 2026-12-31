import { formatDateValue } from '../../../../../shared/lib/local-date.utils';
import { MS_PER_DAY } from '../../../../../shared/lib/time.constants';

export function formatPremiumMediumDate(value: string | null | undefined, locale: string): string | null {
    return formatDateValue(value, locale, {
        dateStyle: 'medium',
    });
}

export function premiumTrialDaysLeft(end: string | null, now: number): number | null {
    const remaining = end === null ? 0 : Date.parse(end) - now;
    return remaining > 0 ? Math.ceil(remaining / MS_PER_DAY) : null;
}

export function formatCheckoutDeadline(value: string | null | undefined, locale: string): string | null {
    return formatDateValue(value, locale, { dateStyle: 'medium', timeStyle: 'short' });
}
