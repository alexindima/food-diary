import type { MealPreviewEntry } from '../../../../components/shared/meals-preview/meals-preview-lib/meals-preview.types';
import type { NutrientBar } from '../../../../components/shared/nutrition-summary/nutrition-summary.types';
import type { CyclePredictions, CycleResponse } from '../../../../shared/models/cycle.data';
import type { DailyAdvice } from '../../../../shared/models/daily-advice.data';
import type { DashboardHydrationHistory } from '../../../../shared/models/dashboard.data';
import type { FastingSession } from '../../../../shared/models/fasting.data';
import type { CalendarDate } from '../../../../shared/models/semantics/date-value';
import type { UserId } from '../../../../shared/models/semantics/entity-id';
import type { TdeeInsight } from '../../../../shared/models/tdee-insight.data';
import type { WeightTrendPoint } from '../../components/weight-trend-card/weight-trend-card';

export type DashboardHeaderState = {
    fullTitleKey: string;
    compactTitleKey: string;
    titleParams: { date: string } | null;
    selectedDateLabel: string;
};

export type DashboardBlockId =
    'fasting' | 'summary' | 'meals' | 'nutrition' | 'hydration' | 'cycle' | 'weight' | 'waist' | 'tdee' | 'advice';

export type DashboardBlockState = {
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
    history?: DashboardHydrationHistory | null;
};

export type DashboardCycleCardState = {
    cycle: CycleResponse | null;
    predictions: CyclePredictions | null;
};

export type DashboardFastingSession = FastingSession | null;

export type DashboardSummaryData = {
    dailyGoal: number;
    mealCount?: number;
    dailyConsumed: number;
    weeklyConsumed: number;
    weeklyGoal: number | null;
    nutrientBars: NutrientBar[] | null;
};

export type DashboardMealPreviewEntry = MealPreviewEntry;
export type DashboardWeightTrendPoint = WeightTrendPoint;
export type DashboardDailyAdvice = DailyAdvice | null;
export type DashboardTdeeInsight = TdeeInsight | null;
