import { signal } from '@angular/core';

import type { TrendNutrient } from './nutrition-trend-view';

export const SHORT_TREND_DAYS = 3;
export const DEFAULT_TREND_DAYS = 7;
type TrendRange = typeof SHORT_TREND_DAYS | typeof DEFAULT_TREND_DAYS;

/** A page can retain display preferences across day changes without retaining any records. */
export class NutritionTrendSelection {
    public readonly activeNutrient = signal<TrendNutrient | null>(null);
    public readonly visibleDays = signal<TrendRange>(DEFAULT_TREND_DAYS);
}
