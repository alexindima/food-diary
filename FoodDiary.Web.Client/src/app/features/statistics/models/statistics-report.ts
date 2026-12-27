export type DateRange = { start: Date; end: Date };

export const STATISTICS_METRICS = ['calories', 'macros', 'protein', 'fat', 'carbs', 'fiber', 'water'] as const;
export type StatisticsMetric = (typeof STATISTICS_METRICS)[number];
export type DailyMetric = Exclude<StatisticsMetric, 'macros'>;
export type StatisticsValues = Record<DailyMetric, number | null>;
export type StatisticsGrain = 'day' | 'week' | 'fortnight' | 'month';
export type StatisticsMode = 'bars' | 'line';
export type StatisticsBucket = DateRange & {
    days: number;
    tracked: number;
    values: StatisticsValues;
    goals: StatisticsValues;
    previous: StatisticsValues;
    // Current metric split into breakfast, lunch, dinner, snack, other or water time bands.
    parts: readonly number[];
};
export type StatisticsComparison = {
    average: number | null;
    tracked: number;
    days: number;
};
export type StatisticsReport = {
    metric: StatisticsMetric;
    mode: StatisticsMode;
    compare: boolean;
    comparisonAvailable: boolean;
    grain: StatisticsGrain;
    buckets: readonly StatisticsBucket[];
    selectedIndex: number;
    selected: StatisticsBucket;
    overall: StatisticsBucket;
    mean: boolean;
    drilled: boolean;
    chartRange: DateRange;
    weekdays: StatisticsComparison;
    weekends: StatisticsComparison;
    currentPeriod: StatisticsComparison;
    previousPeriod: StatisticsComparison;
};
export type StatisticsMeasures = Record<'weight' | 'waist' | 'water', ReadonlyArray<number | null>>;
