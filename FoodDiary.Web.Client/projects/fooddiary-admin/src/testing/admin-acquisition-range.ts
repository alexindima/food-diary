import type { MarketingAttributionSummary } from '../app/features/admin-acquisition/models/admin-acquisition.data';
import type { MarketingAttributionRange } from '../app/features/admin-acquisition/models/admin-acquisition-range';
import { adminUtcInstant } from '../app/shared/models/semantics/admin-meaning';

const HOUR_MS = 3_600_000;

export function emptyRange(params: Record<string, string | number>): MarketingAttributionRange {
    const fromUtc = String(params['fromUtc']);
    const toUtc = String(params['toUtc']);
    const hours = (Date.parse(toUtc) - Date.parse(fromUtc)) / HOUR_MS;
    const summary: MarketingAttributionSummary = {
        windowHours: hours,
        generatedAtUtc: toUtc,
        events: 0,
        visits: 0,
        signups: 0,
        premiumStarts: 0,
        anonymousVisitors: 0,
        sessions: 0,
        attributedEvents: 0,
        organicEvents: 0,
        attributedVisits: 0,
        organicVisits: 0,
        signupRatePercent: 0,
        premiumRatePercent: 0,
        lastEventAtUtc: null,
        topCampaigns: [],
        topSources: [],
        recentEvents: [],
    };
    return {
        fromUtc: adminUtcInstant(fromUtc),
        toUtc,
        previousFromUtc: adminUtcInstant(new Date(Date.parse(fromUtc) - hours * HOUR_MS).toISOString()),
        current: summary,
        previous: summary,
        byDay: [],
        eventTotal: 0,
    };
}
