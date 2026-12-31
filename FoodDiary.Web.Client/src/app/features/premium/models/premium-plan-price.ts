import type { BillingPlan } from '../../../shared/models/billing.models';

export type PremiumPlanPrice = {
    formattedTotal: string;
    currencyCode: string;
    /** Tax-inclusive amount in the preview currency's smallest unit, only for comparable recurring prices. */
    totalMinor?: number;
};

export type PremiumPlanPrices = Partial<Record<BillingPlan, PremiumPlanPrice>>;
export type PaddlePlanPriceIds = Record<BillingPlan, string>;
