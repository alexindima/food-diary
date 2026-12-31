import { describe, expect, it } from 'vitest';

import { formatPremiumMediumDate, premiumTrialDaysLeft } from './premium-access-date.utils';

describe('formatPremiumMediumDate', () => {
    it('formats valid dates with provided locale', () => {
        expect(formatPremiumMediumDate('2026-05-15T00:00:00Z', 'en-US')).toBe('May 15, 2026');
    });

    it('returns null for empty or invalid dates', () => {
        expect(formatPremiumMediumDate(null, 'en-US')).toBeNull();
        expect(formatPremiumMediumDate('', 'en-US')).toBeNull();
        expect(formatPremiumMediumDate('not-a-date', 'en-US')).toBeNull();
    });
});

describe('premiumTrialDaysLeft', () => {
    it('rounds fractional trial days up without inventing another day at the end', () => {
        const start = Date.parse('2026-05-13T07:50:00Z');
        const roundedDays = 3;
        expect(premiumTrialDaysLeft('2026-05-15T07:50:01Z', start)).toBe(roundedDays);
        expect(premiumTrialDaysLeft('2026-05-15T07:50:00Z', start)).toBe(2);
        expect(premiumTrialDaysLeft('2026-05-13T07:50:00Z', start)).toBeNull();
        expect(premiumTrialDaysLeft(null, start)).toBeNull();
    });
});
