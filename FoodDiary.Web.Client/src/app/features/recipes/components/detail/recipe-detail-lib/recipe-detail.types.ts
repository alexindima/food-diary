export type RecipeDetailAction = 'Edit' | 'Delete' | 'Duplicate' | 'FavoriteChanged' | 'PlanChanged' | 'WeightChanged' | 'AddToMeal';

export type MacroBlock = {
    labelKey: string;
    value: number | null;
    unitKey: string;
    color: string;
    percent: number | null;
};

export type IngredientPreviewItem = {
    name: string;
    amount: number | string;
    unitKey: string | null;
};

export class RecipeDetailActionResult {
    public constructor(
        public id: string,
        public action: RecipeDetailAction,
        public favoriteChanged = false,
    ) {}
}
