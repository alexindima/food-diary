import type { AdminCalendarDate, AdminUtcInstant } from '../../../shared/models/semantics/admin-meaning';

export type AdminRetentionCohort = {
    date: AdminCalendarDate;
    registered: number;
    activatedWithinSevenDays: number | null;
    day1: number | null;
    day7: number | null;
    day30: number | null;
};

export type AdminRetentionReport = {
    fromUtc: string;
    toUtc: string;
    asOfUtc: AdminUtcInstant;
    cohortFromUtc: string;
    cohortToUtc: string;
    mealEntriesInPeriod: number;
    activeUsersInPeriod: number;
    cohorts: AdminRetentionCohort[];
    activityByDay: Array<{ date: AdminCalendarDate; activeUsers: number; mealEntries: number }>;
};
