import type { AdminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
import type { MarketingAttributionSummary } from './admin-acquisition.data';

export type MarketingAttributionRange = {
    fromUtc: AdminUtcInstant;
    toUtc: string;
    previousFromUtc: AdminUtcInstant;
    current: MarketingAttributionSummary;
    previous: MarketingAttributionSummary;
    byDay: Array<{ date: string; visits: number; signups: number; premiumStarts: number }>;
    eventTotal: number;
};
