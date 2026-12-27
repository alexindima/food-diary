import type { FdUiSegmentedToggleOption } from 'fd-ui-kit';

import type { StatisticsRange } from './statistics-data-mapper';

export const STATISTICS_RANGE_TABS: Array<FdUiSegmentedToggleOption<StatisticsRange>> = [
    { value: 'week', labelKey: 'STATISTICS.RANGES.WEEK' },
    { value: 'month', labelKey: 'STATISTICS.RANGES.MONTH' },
    { value: 'quarter', labelKey: 'STATISTICS.RANGES.QUARTER' },
    { value: 'halfYear', labelKey: 'STATISTICS.RANGES.HALF_YEAR' },
    { value: 'year', labelKey: 'STATISTICS.RANGES.YEAR' },
    { value: 'custom', labelKey: 'STATISTICS.RANGES.CUSTOM' },
];
