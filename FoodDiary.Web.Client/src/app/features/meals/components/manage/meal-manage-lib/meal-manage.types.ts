import type { ImageSelection } from '../../../../../shared/models/image-upload.data';
import type { MealSourceType } from '../../../../../shared/models/meal.data';
import type { Product } from '../../../../../shared/models/product.data';
import type { Recipe } from '../../../../../shared/models/recipe.data';
import type { RecipeServings } from '../../../../../shared/models/semantics/meal-quantity';
import type { ServingMassResult } from '../../../lib/recipe-serving/recipe-display-amount';

export type MealFormValues = {
    date: string;
    time: string;
    mealType: string | null;
    items: MealItemFormValues[];
    comment: string | null;
    imageUrl: ImageSelection | null;
    isNutritionAutoCalculated: boolean;
    manualCalories: number | null;
    manualProteins: number | null;
    manualFats: number | null;
    manualCarbs: number | null;
    manualFiber: number | null;
    manualAlcohol: number | null;
    preMealSatietyLevel: number | null;
    postMealSatietyLevel: number | null;
};

export type MealItemFormValues = {
    sourceType: MealSourceType;
    product: Product | null;
    recipe: Recipe | null;
    amount: number | null;
    // The unit and conversion rate of the current recipe input. Empty and product rows carry unknown.
    recipeMass: ServingMassResult;
    originalRecipeServings?: RecipeServings;
};

export type SelectedMealSource =
    | { sourceType: MealSourceType.Product; product: Product; recipe: null }
    | { sourceType: MealSourceType.Recipe; product: null; recipe: Recipe };

export type MealManualItemDialogResult = SelectedMealSource & {
    additional?: MealManualItemDialogResult[];
    amount: number;
    recipeMass: ServingMassResult;
    originalRecipeServings?: RecipeServings;
};

export type CommittedMealItemFormValues = MealItemFormValues & ({ recipe: null } | { recipe: Recipe; amount: number });

export type CommittedMealFormValues = Omit<MealFormValues, 'items'> & { items: CommittedMealItemFormValues[] };

export type NutritionTotals = {
    calories: number | null;
    proteins: number | null;
    fats: number | null;
    carbs: number | null;
    fiber: number | null;
    alcohol: number | null;
};

export type NutritionMode = 'auto' | 'manual';
export type MacroKey = 'proteins' | 'fats' | 'carbs';

export type MacroBarSegment = {
    key: MacroKey;
    percent: number;
};

export type MacroBarState = {
    isEmpty: boolean;
    segments: MacroBarSegment[];
};

export type CalorieMismatchWarning = {
    expectedCalories: number;
    actualCalories: number;
};

export type MealNutritionSummaryState = {
    autoTotals: NutritionTotals;
    summaryTotals: NutritionTotals;
    warning: CalorieMismatchWarning | null;
};
