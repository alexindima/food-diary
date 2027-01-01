import type { Meal } from '../../../../../shared/models/meal.data';
import type { UtcInstant } from '../../../../../shared/models/semantics/date-value';
import type { MealId } from '../../../../../shared/models/semantics/entity-id';

export type MealDetailData = Meal & {
    displayZone?: string;
    repeatDate?: Date;
    startInRepeat?: boolean;
    repeatType?: string;
};

export class MealDetailActionResult {
    public constructor(
        public id: MealId,
        public action: MealDetailAction,
        public favoriteChanged = false,
        public repeatedAt?: UtcInstant,
    ) {}
}

export type MealDetailAction = 'Edit' | 'Delete' | 'Repeat' | 'FavoriteChanged';

export type MealSatietyMeta = {
    emoji: string;
    title: string;
    description: string;
};

export type MealDetailItemPreview = {
    calories?: number | null;
    grams?: number | null;
    isRecipe?: boolean;
    name: string;
    amount: number;
    unitKey: string | null;
    unitText: string | null;
};

export type MealMacroBlock = {
    labelKey: string;
    value: number;
    unitKey: string;
    color: string;
    percent: number;
};
