import type { FdUiCardLoading } from 'fd-ui-kit';

import type { DayNutritionSummaryData } from '../../../../components/shared/day-nutrition-summary/day-summary.types';
import type { CyclePredictions, CycleResponse } from '../../../../shared/models/cycle.data';
import type { DailyAdvice } from '../../../../shared/models/daily-advice.data';
import type { FastingSession } from '../../../../shared/models/fasting.data';
import type { CalendarDate } from '../../../../shared/models/semantics/date-value';
import type { UserId } from '../../../../shared/models/semantics/entity-id';
import type { TdeeInsight } from '../../../../shared/models/tdee-insight.data';
import type { WeightTrendPoint } from '../../components/weight-trend-card/weight-trend-card';
import type { HydrationHistoryView } from '../../lib/hydration-history';

export type DashboardHeaderState = {
    fullTitleKey: string;
    compactTitleKey: string;
    titleParams: { date: string } | null;
    selectedDateLabel: string;
};

export type DashboardBlockId =
    'fasting' | 'summary' | 'meals' | 'nutrition' | 'hydration' | 'cycle' | 'weight' | 'waist' | 'tdee' | 'advice';

export type DashboardBlockState = {
    blockId: DashboardBlockId;
    loading: FdUiCardLoading;
    compact: boolean;
    ariaDescription: string | null;
    hidden: boolean;
    role: 'button' | null;
    tabIndex: number;
    ariaPressed: boolean | null;
    ariaDisabled: boolean | null;
    ariaLabel: string | null;
    inert: string | null;
};

export type DashboardBlockStateOptions = {
    alwaysInteractive?: boolean;
    locked?: boolean;
    editingLabelKey: string;
    editingHintKey?: string;
    defaultLabelKey?: string;
};

export type DashboardMealsPreviewState = {
    emptyKey: string;
    showDateActions: boolean;
    showEmptyState: boolean;
};

export type DashboardHydrationCardState = {
    ownerId: UserId | null;
    day: CalendarDate;
    total: number;
    goal: number | null;
    history?: HydrationHistoryView | null;
};

export type DashboardCycleCardState = {
    cycle: CycleResponse | null;
    predictions: CyclePredictions | null;
};

export type DashboardFastingSession = FastingSession | null;

export type DashboardSummaryData = DayNutritionSummaryData;

export type { DashboardMealPreviewEntry } from '../../lib/dashboard-nutrition.utils';
export type DashboardWeightTrendPoint = WeightTrendPoint;
export type DashboardDailyAdvice = DailyAdvice | null;
export type DashboardTdeeInsight = TdeeInsight | null;
