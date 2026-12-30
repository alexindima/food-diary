import type { MeasurementUnit } from '../../../shared/models/product.data';
import type { EntityId, MealPlanDayId, MealPlanId, MealPlanMealId, ProductId, RecipeId } from '../../../shared/models/semantics/entity-id';
import type { PlanDayNumber, PlanDurationDays, PlannedMealType, PlannedServings } from './meal-plan-values';
type PlanSchedule = {
    scheduleRevision?: string | null;
    sourcePlanId?: MealPlanId | null;
    savedPlanId?: MealPlanId | null;
    isActive?: boolean;
    startDate?: string | null;
    averageCaloriesPerDay?: number | null;
    coverImageUrl?: string | null;
};

export type MealPlanSummary = PlanSchedule & {
    mealsPerDay?: number | null;
    id: MealPlanId;
    name: string;
    description?: string | null;
    dietType: DietType;
    durationDays: PlanDurationDays;
    targetCaloriesPerDay?: number | null;
    isCurated: boolean;
    totalRecipes: number;
    totalProducts?: number;
};

export type MealPlan = PlanSchedule & {
    revision?: string | null;
    id: MealPlanId;
    name: string;
    description?: string | null;
    dietType: DietType;
    durationDays: PlanDurationDays;
    targetCaloriesPerDay?: number | null;
    isCurated: boolean;
    days: MealPlanDay[];
};

export type MealPlanDay = {
    id: MealPlanDayId;
    dayNumber: PlanDayNumber;
    hasUnavailableMeals?: boolean;
    meals: MealPlanMeal[];
    products?: MealPlanProduct[];
};

export type MealPlanProduct = {
    id: EntityId<'meal-plan-product'>;
    mealType: PlannedMealType;
    productId: ProductId;
    name: string;
    amount: number;
    unit: MeasurementUnit;
    measurementRevision?: number;
    baseAmount?: number;
    caloriesPerBase?: number | null;
    proteinsPerBase?: number | null;
    fatsPerBase?: number | null;
    carbsPerBase?: number | null;
    calories?: number | null;
    proteins?: number | null;
    fats?: number | null;
    carbs?: number | null;
};

export type MealPlanMeal = {
    id: MealPlanMealId;
    mealType: PlannedMealType;
    recipeId: RecipeId;
    recipeName?: string | null;
    recipeImageUrl?: string | null;
    recipeServingRevision?: string | null;
    servings: PlannedServings;
    calories?: number | null;
    proteins?: number | null;
    fats?: number | null;
    carbs?: number | null;
};

export type DietType = 'Balanced' | 'HighProtein' | 'LowCarb' | 'Keto' | 'Mediterranean' | 'Vegan' | 'Vegetarian';

export const DIET_TYPES: Array<{ value: DietType; labelKey: string }> = [
    { value: 'Balanced', labelKey: 'MEAL_PLANS.DIET_TYPE.BALANCED' },
    { value: 'HighProtein', labelKey: 'MEAL_PLANS.DIET_TYPE.HIGH_PROTEIN' },
    { value: 'LowCarb', labelKey: 'MEAL_PLANS.DIET_TYPE.LOW_CARB' },
    { value: 'Keto', labelKey: 'MEAL_PLANS.DIET_TYPE.KETO' },
    { value: 'Mediterranean', labelKey: 'MEAL_PLANS.DIET_TYPE.MEDITERRANEAN' },
    { value: 'Vegan', labelKey: 'MEAL_PLANS.DIET_TYPE.VEGAN' },
    { value: 'Vegetarian', labelKey: 'MEAL_PLANS.DIET_TYPE.VEGETARIAN' },
];
