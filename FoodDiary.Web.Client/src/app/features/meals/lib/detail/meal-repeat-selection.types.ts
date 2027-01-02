import type { UtcInstant } from '../../../../shared/models/semantics/date-value';

export type MealRepeatSelectionRequest = {
    targetDate: UtcInstant;
    mealType: string;
    timeZoneId: string;
    expectedRevision: string;
    servings: number;
    items?: Array<{ id: string; amount: number }>;
    allowDuplicate: boolean;
};
