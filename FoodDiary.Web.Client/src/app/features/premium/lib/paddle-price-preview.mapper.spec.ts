import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { comparePremiumPlanPrices, mapPaddlePlanPrices } from './paddle-price-preview.mapper';

const PRICE_IDS = { monthly: 'pri_month', yearly: 'pri_year' };

describe('mapPaddlePlanPrices', () => {
    it('matches reordered catalog prices and uses preview currency and tax-inclusive totals', () => {
        const response = createPreview();

        expect(mapPaddlePlanPrices(response, PRICE_IDS)).toEqual({
            monthly: { formattedTotal: '€9.49', currencyCode: 'EUR' },
            yearly: { formattedTotal: '€79.90', currencyCode: 'EUR' },
        });
    });

    it.each(['currency', 'missing-price', 'interval', 'frequency', 'empty-total'])(
        'rejects an incomplete or mismatched %s preview',
        problem => {
            const response = createPreview();
            const monthly = requiredItem(response.data.details.lineItems, 1);
            if (problem === 'currency') {
                response.data.currencyCode = '';
            }
            if (problem === 'missing-price') {
                monthly.price.id = 'pri_other';
            }
            if (problem === 'interval') {
                monthly.price.billingCycle.interval = 'year';
            }
            if (problem === 'frequency') {
                monthly.price.billingCycle.frequency = 3;
            }
            if (problem === 'empty-total') {
                monthly.formattedTotals.total = ' ';
            }

            expect(() => mapPaddlePlanPrices(response, PRICE_IDS)).toThrow();
        },
    );
});

describe('comparePremiumPlanPrices', () => {
    it('omits comparisons for unsupported currencies and prices below one rounded minor unit per month', () => {
        const monthly = { currencyCode: 'USD', formattedTotal: '$1', totalMinor: 100 };
        const yearly = { currencyCode: 'USD', formattedTotal: '$0.01', totalMinor: 1 };
        expect(comparePremiumPlanPrices({ monthly, yearly }, 'en')).toBeNull();
        const unsupported = { ...monthly, currencyCode: 'ZZZ' };
        expect(comparePremiumPlanPrices({ monthly: unsupported, yearly: unsupported }, 'en')).toBeNull();
    });

    it('does not guess a currency scale when the formatter omits the precision', () => {
        const options = new Intl.NumberFormat('en').resolvedOptions();
        const formatter = vi.spyOn(Intl.NumberFormat.prototype, 'resolvedOptions').mockReturnValueOnce({
            ...options,
            maximumFractionDigits: undefined,
        });
        try {
            const price = { currencyCode: 'USD', formattedTotal: '$10', totalMinor: 1000 };
            expect(comparePremiumPlanPrices({ monthly: price, yearly: price }, 'en')).toBeNull();
        } finally {
            formatter.mockRestore();
        }
    });

    it('uses localized minor units and tax-inclusive totals without parsing the formatted text', () => {
        const response = createPreview();
        Object.assign(requiredItem(response.data.details.lineItems, 0), { totals: { total: '7990', discount: '0' }, quantity: 1 });
        Object.assign(requiredItem(response.data.details.lineItems, 1), { totals: { total: '949', discount: '0' }, quantity: 1 });
        const prices = mapPaddlePlanPrices(response, PRICE_IDS);
        expect(comparePremiumPlanPrices(prices, 'en-US')).toEqual({
            annualSavings: '€33.98',
            percentage: 30,
            monthlyEquivalent: '€6.66',
        });
        expect(comparePremiumPlanPrices(prices, 'ru')?.monthlyEquivalent).toContain('6,66');
    });

    it('omits trailing decimals for whole amounts and keeps fractional monthly equivalents', () => {
        const prices = {
            monthly: { currencyCode: 'RUB', formattedTotal: '349 ₽', totalMinor: 34_900 },
            yearly: { currencyCode: 'RUB', formattedTotal: '2 990 ₽', totalMinor: 299_000 },
        };
        expect(comparePremiumPlanPrices(prices, 'ru')).toEqual({
            annualSavings: '1\u00A0198\u00A0₽',
            percentage: 29,
            monthlyEquivalent: '249,17\u00A0₽',
        });
    });

    it('handles zero decimal currencies and suppresses savings when annual billing is not cheaper', () => {
        const prices = {
            monthly: { currencyCode: 'JPY', formattedTotal: '¥500', totalMinor: 500 },
            yearly: { currencyCode: 'JPY', formattedTotal: '¥7,000', totalMinor: 7000 },
        };
        expect(comparePremiumPlanPrices(prices, 'en-US')).toEqual({
            annualSavings: null,
            percentage: null,
            monthlyEquivalent: '¥583',
        });
        expect(comparePremiumPlanPrices({ ...prices, monthly: { ...prices.monthly, currencyCode: 'EUR' } }, 'en')).toBeNull();
    });

    it.each(['', '-100', '0', '8.50', '€949', '9007199254740995'])('skips an untrusted raw total %s', total => {
        const response = createPreview();
        Object.assign(requiredItem(response.data.details.lineItems, 1), { totals: { total } });
        const prices = mapPaddlePlanPrices(response, PRICE_IDS);
        expect(prices.monthly.totalMinor).toBeUndefined();
        expect(prices.monthly.formattedTotal).toBe('€9.49');
    });

    it('does not extrapolate an introductory discount or trial over 12 months', () => {
        const response = createPreview();
        Object.assign(requiredItem(response.data.details.lineItems, 0), { totals: { total: '7990', discount: '250' } });
        const monthly = requiredItem(response.data.details.lineItems, 1);
        Object.assign(monthly, { totals: { total: '949' } });
        Object.assign(monthly.price, { trialPeriod: { interval: 'day', frequency: 3 } });
        const prices = mapPaddlePlanPrices(response, PRICE_IDS);
        expect(prices.monthly.totalMinor).toBeUndefined();
        expect(prices.yearly.totalMinor).toBeUndefined();
    });
});

function createPreview(): {
    data: {
        currencyCode: string;
        details: {
            lineItems: Array<{
                price: { id: string; unitPrice: { currencyCode: string }; billingCycle: { interval: string; frequency: number } };
                formattedTotals: { total: string; subtotal: string };
            }>;
        };
    };
} {
    return {
        data: {
            currencyCode: 'EUR',
            details: {
                lineItems: [
                    {
                        price: { id: 'pri_year', unitPrice: { currencyCode: 'USD' }, billingCycle: { interval: 'year', frequency: 1 } },
                        formattedTotals: { total: '€79.90', subtotal: '€66.03' },
                    },
                    {
                        price: { id: 'pri_month', unitPrice: { currencyCode: 'USD' }, billingCycle: { interval: 'month', frequency: 1 } },
                        formattedTotals: { total: ' €9.49 ', subtotal: '€7.84' },
                    },
                ],
            },
        },
    };
}
