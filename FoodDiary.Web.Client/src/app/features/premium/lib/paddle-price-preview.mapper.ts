import { getNumberProperty, getRecordProperty, getStringProperty } from '../../../shared/lib/unknown-value.utils';
import type { BillingPlan } from '../../../shared/models/billing.models';
import type { PaddlePlanPriceIds, PremiumPlanPrice, PremiumPlanPrices } from '../models/premium-plan-price';

const MONTHS_PER_YEAR = 12;
const FULL_PERCENT = 100;
const DECIMAL_BASE = 10;

export function mapPaddlePlanPrices(response: unknown, priceIds: PaddlePlanPriceIds): Record<BillingPlan, PremiumPlanPrice> {
    const data = getRecordProperty(response, 'data');
    const currencyCode = getStringProperty(data, 'currencyCode');
    const items = getRecordProperty(getRecordProperty(data, 'details'), 'lineItems');
    if (currencyCode === undefined || !/^[A-Z]{3}$/.test(currencyCode) || !Array.isArray(items)) {
        throw new Error('Paddle price preview is invalid');
    }

    return {
        monthly: readPlanPrice(items, priceIds.monthly, 'month', currencyCode),
        yearly: readPlanPrice(items, priceIds.yearly, 'year', currencyCode),
    };
}

function readPlanPrice(items: unknown[], priceId: string, interval: string, currencyCode: string): PremiumPlanPrice {
    const matches = items.filter(value => getStringProperty(getRecordProperty(value, 'price'), 'id') === priceId);
    const [item] = matches;
    const price = getRecordProperty(item, 'price');
    const cycle = getRecordProperty(price, 'billingCycle');
    const quantity = getRecordProperty(item, 'quantity');
    const formattedTotal = getStringProperty(getRecordProperty(item, 'formattedTotals'), 'total')?.trim();
    if (
        formattedTotal === undefined ||
        matches.length !== 1 ||
        formattedTotal.length === 0 ||
        getStringProperty(cycle, 'interval') !== interval ||
        getNumberProperty(cycle, 'frequency') !== 1 ||
        (quantity !== undefined && quantity !== 1)
    ) {
        throw new Error('Paddle plan price is unavailable');
    }

    const amount = recurringTotal(getRecordProperty(item, 'totals'), getRecordProperty(price, 'trialPeriod'));
    const result: PremiumPlanPrice = { formattedTotal, currencyCode };
    if (amount !== null) {
        result.totalMinor = amount;
    }
    return result;
}

// Keep Paddle's localized total intact. A trial or introductory discount may not recur.
function recurringTotal(totals: unknown, trial: unknown): number | null {
    const raw = getStringProperty(totals, 'total');
    const discount = getRecordProperty(totals, 'discount');
    if (
        raw === undefined ||
        (trial !== undefined && trial !== null) ||
        (discount !== undefined && discount !== '0') ||
        !/^[0-9]+$/.test(raw)
    ) {
        return null;
    }
    const amount = Number(raw);
    return amount > 0 && Number.isSafeInteger(amount) ? amount : null;
}

export function formatPremiumPlanPrice(price: PremiumPlanPrice | null | undefined): string | undefined {
    if (price === null || price === undefined) {
        return undefined;
    }
    return /[\p{Sc}\p{L}]/u.test(price.formattedTotal) ? price.formattedTotal : `${price.formattedTotal}\u00A0${price.currencyCode}`;
}

export type PremiumPriceComparison = {
    monthlyEquivalent: string;
    annualSavings: string | null;
    percentage: number | null;
};

export function comparePremiumPlanPrices(prices: PremiumPlanPrices, locale: string): PremiumPriceComparison | null {
    const { monthly, yearly } = prices;
    if (!isComparable(monthly) || !isComparable(yearly) || monthly.currencyCode !== yearly.currencyCode) {
        return null;
    }
    const currency = yearly.currencyCode;
    const annualCost = monthly.totalMinor * MONTHS_PER_YEAR;
    const monthShare = Math.round(yearly.totalMinor / MONTHS_PER_YEAR);
    if (monthShare === 0 || !Number.isSafeInteger(annualCost) || !Intl.supportedValuesOf('currency').includes(currency)) {
        return null;
    }
    const formatter = new Intl.NumberFormat(locale, { style: 'currency', currency });
    const digits = formatter.resolvedOptions().maximumFractionDigits;
    if (digits === undefined) {
        return null;
    }
    const scale = DECIMAL_BASE ** digits;
    const formatAmount = (minor: number): string => {
        if (minor % scale === 0) {
            return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 }).format(minor / scale);
        }
        return formatter.format(minor / scale);
    };
    const difference = annualCost - yearly.totalMinor;
    return {
        monthlyEquivalent: formatAmount(monthShare),
        annualSavings: difference > 0 ? formatAmount(difference) : null,
        percentage: savingsPercentage(difference, annualCost),
    };
}

function isComparable(price: PremiumPlanPrice | undefined): price is PremiumPlanPrice & { totalMinor: number } {
    return price?.totalMinor !== undefined && price.totalMinor > 0 && Number.isSafeInteger(price.totalMinor);
}

function savingsPercentage(difference: number, annualCost: number): number | null {
    const percentage = Math.round((difference / annualCost) * FULL_PERCENT);
    return percentage > 0 && percentage < FULL_PERCENT ? percentage : null;
}
