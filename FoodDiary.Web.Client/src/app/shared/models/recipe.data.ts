import type { NutrientData } from './charts.data';
import type { PageOf } from './page-of.data';
import type { RecipeIngredient } from './recipe-ingredient';
export type { RecipeIngredient } from './recipe-ingredient';
import type { QualityGrade } from './quality-grade.data';
import type { RecipeCategory } from './recipe-category';
import type { UtcInstant } from './semantics/date-value';
import type { FavoriteRecipeId, ImageAssetId, RecipeId } from './semantics/entity-id';

export enum RecipeVisibility {
    Private = 'Private',
    Public = 'Public',
}

export const RECIPE_PUBLICATION_STATUSES = ['Pending', 'NeedsReview', 'ChangesRequested', 'CheckDelayed'] as const;
export type RecipePublicationStatus = (typeof RECIPE_PUBLICATION_STATUSES)[number];

export type Recipe = {
    preferredServings?: number | null;
    unknownNutrients?: string[] | null;
    revision?: string | null;
    servingRevision?: string | null;
    /** Present only on diary snapshots. Null means the original weight was unknown. */
    snapshotTotalGrams?: number | null;
    language?: string;
    languageConfirmed?: boolean;
    id: RecipeId;
    name: string;
    description?: string | null;
    comment?: string | null;
    category?: RecipeCategory | null;
    imageUrl?: string | null;
    images?: Array<{ imageAssetId: string; imageUrl: string }>;
    imageAssetId?: ImageAssetId | null;
    prepTime?: number | null;
    cookTime?: number | null;
    cookedWeightGrams?: number | null;
    servings: number;
    visibility: RecipeVisibility;
    publicationRevisionId?: string | null;
    publicationStatus?: RecipePublicationStatus | null;
    publicationReason?: string | null;
    usageCount: number;
    createdAt: UtcInstant;
    isOwnedByCurrentUser: boolean;
    qualityScore?: number | null;
    qualityGrade?: QualityGrade | null;
    totalCalories?: number | null;
    totalProteins?: number | null;
    totalFats?: number | null;
    totalCarbs?: number | null;
    totalFiber?: number | null;
    totalAlcohol?: number | null;
    missingIngredientCount?: number;
    isNutritionAutoCalculated: boolean;
    manualCalories?: number | null;
    manualProteins?: number | null;
    manualFats?: number | null;
    manualCarbs?: number | null;
    manualFiber?: number | null;
    manualAlcohol?: number | null;
    steps: RecipeStep[];
    nutrientChartData?: NutrientData;
    isFavorite?: boolean;
    favoriteRecipeId?: FavoriteRecipeId | null;
};

export type RecipeStep = {
    images?: Array<{ imageAssetId: string; imageUrl: string }>;
    id: string;
    stepNumber: number;
    title?: string | null;
    instruction: string;
    imageUrl?: string | null;
    imageAssetId?: string | null;
    ingredients: RecipeIngredient[];
};

export type RecipeFilters = {
    search?: string | null;
    category?: string | null;
    maxTotalTime?: number | null;
    caloriesFrom?: number | null;
    caloriesTo?: number | null;
    hasImage?: boolean | null;
};

export type RecipeOverview = {
    mineTotalCount?: number;
    recentItems: Recipe[];
    allRecipes: PageOf<Recipe>;
    favoriteItems: FavoriteRecipe[];
    favoriteTotalCount: number;
};

export type FavoriteRecipe = {
    preferredServings?: number | null;
    cookedWeightGrams?: number | null;
    servingRevision?: string | null;
    unknownNutrients?: string[] | null;
    totalAlcohol?: number;
    id: FavoriteRecipeId;
    recipeId: RecipeId;
    name?: string | null;
    createdAtUtc: UtcInstant;
    recipeName: string;
    imageUrl?: string | null;
    totalCalories?: number | null;
    servings: number;
    totalTimeMinutes?: number | null;
    ingredientCount: number;
    ingredientNames?: string[];
    totalProteins?: number;
    totalFats?: number;
    totalCarbs?: number;
    totalFiber?: number;
};

export type RecipeDto = {
    language?: string;
    languageConfirmed?: boolean;
    name: string;
    description?: string | null;
    comment?: string | null;
    category?: RecipeCategory | null;
    imageUrl?: string | null;
    imageAssetIds?: string[];
    imageAssetId?: string | null;
    prepTime?: number | null;
    cookTime?: number | null;
    cookedWeightGrams?: number | null;
    servings: number;
    visibility: RecipeVisibility;
    calculateNutritionAutomatically: boolean;
    manualCalories?: number | null;
    manualProteins?: number | null;
    manualFats?: number | null;
    manualCarbs?: number | null;
    manualFiber?: number | null;
    manualAlcohol?: number | null;
    steps: RecipeStepDto[];
};

export type RecipeStepDto = {
    imageAssetIds?: string[];
    title?: string | null;
    description: string;
    imageUrl?: string | null;
    imageAssetId?: string | null;
    ingredients: RecipeIngredientDto[];
};

export type RecipeIngredientDto = {
    expectedRecipeRevision?: string;
    expectedProductRevision?: number;
    expectedProductUnit?: string;
    publicName?: string | null;
    publicUnit?: string | null;
    textName?: string | null;
    amountText?: string | null;
    productId?: string;
    nestedRecipeId?: string;
    amount: number;
};
