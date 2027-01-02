import type { RecipeCategory } from '../../../shared/models/recipe-category';
import type { ProductId, RecipeId } from '../../../shared/models/semantics/entity-id';
export type PublicRecipeIngredient = {
    productId?: ProductId | null;
    name: string | null;
    amount: number | null;
    unit: string | null;
    amountText: string | null;
    recipeId: RecipeId | null;
    isAvailable: boolean;
};

export type PublicRecipeStep = {
    stepNumber: number;
    title: string | null;
    instruction: string;
    images: string[];
    ingredients: PublicRecipeIngredient[];
};

export type PublicRecipe = {
    authorName?: string | null;
    language?: string;
    id: RecipeId;
    name: string;
    description: string | null;
    category: RecipeCategory | null;
    imageUrl: string | null;
    images: string[];
    prepTime: number | null;
    cookTime: number | null;
    servings: number;
    cookedWeightGrams?: number | null;
    recommendedPortions?: number | null;
    alternatePortions?: number | null;
    portionGroup?: string | null;
    portionReason?: string | null;
    alternateReason?: string | null;
    totalCalories: number | null;
    totalProteins: number | null;
    totalFats: number | null;
    totalCarbs: number | null;
    totalFiber: number | null;
    totalAlcohol: number | null;
    unknownNutrients?: readonly string[];
    servingRevision?: string;
    missingIngredientCount: number;
    missingIngredientNames?: string[];
    steps: PublicRecipeStep[];
};

export type PublicRecipeFilters = {
    smartPortions?: boolean;
    snack?: boolean;
    snackCalories?: number;
    maxCaloriesPerServing?: number;
    minProteinPerServing?: number;
    favoritesOnly?: boolean;
    remainingCalories?: number;
    remainingProtein?: number;
    remainingFat?: number;
    remainingCarbs?: number;
    page: number;
    search: string;
    category: string;
    maxTotalTime?: number;
    sortBy?: string;
    language?: string;
};
