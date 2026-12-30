import type { MealPlanHttpResponse } from '../../../shared/api/sdk/generated/model/meal-plan-http-response';
import type { MealPlanSummaryHttpResponse } from '../../../shared/api/sdk/generated/model/meal-plan-summary-http-response';
import { requireSdkFields, sdkEnum } from '../../../shared/api/sdk/sdk-response';
import { MeasurementUnit } from '../../../shared/models/product.data';
import { entityId, optionalEntityId } from '../../../shared/models/semantics/entity-id';
import { DIET_TYPES, type MealPlan, type MealPlanSummary } from '../models/meal-plan.data';
import {
    planDayNumberFromStored,
    planDurationDaysFromStored,
    plannedMealTypeFromStored,
    plannedServingsFromStored,
} from '../models/meal-plan-values';

function scheduleIds(value: MealPlanSummaryHttpResponse | MealPlanHttpResponse): {
    savedPlanId: MealPlan['savedPlanId'];
    sourcePlanId: MealPlan['sourcePlanId'];
} {
    return {
        savedPlanId: optionalEntityId<'meal-plan'>(value.savedPlanId),
        sourcePlanId: optionalEntityId<'meal-plan'>(value.sourcePlanId),
    };
}

export function mealPlanSummaryFromSdk(response: MealPlanSummaryHttpResponse): MealPlanSummary {
    const value = requireSdkFields(response, ['id', 'name', 'dietType', 'durationDays', 'isCurated', 'totalRecipes']);
    return {
        ...value,
        ...scheduleIds(value),
        id: entityId<'meal-plan'>(value.id),
        durationDays: planDurationDaysFromStored(value.durationDays),
        dietType: sdkEnum(
            value.dietType,
            DIET_TYPES.map(item => item.value),
        ),
    };
}

export function mealPlanFromSdk(response: MealPlanHttpResponse): MealPlan {
    const value = requireSdkFields(response, ['id', 'name', 'dietType', 'durationDays', 'isCurated', 'days']);
    return {
        ...value,
        ...scheduleIds(value),
        id: entityId<'meal-plan'>(value.id),
        durationDays: planDurationDaysFromStored(value.durationDays),
        dietType: sdkEnum(
            value.dietType,
            DIET_TYPES.map(item => item.value),
        ),
        days: value.days.map(dayResponse => {
            const day = requireSdkFields(dayResponse, ['id', 'dayNumber', 'meals']);
            return {
                ...day,
                id: entityId<'meal-plan-day'>(day.id),
                dayNumber: planDayNumberFromStored(day.dayNumber),
                products: day.products?.map(responseProduct => {
                    const product = requireSdkFields(responseProduct, ['id', 'mealType', 'productId', 'name', 'amount', 'unit']);
                    return {
                        ...product,
                        id: entityId<'meal-plan-product'>(product.id),
                        productId: entityId<'product'>(product.productId),
                        unit: sdkEnum(product.unit.toUpperCase(), Object.values(MeasurementUnit)),
                        mealType: plannedMealTypeFromStored(product.mealType),
                    };
                }),
                meals: day.meals.map(responseMeal => {
                    const meal = requireSdkFields(responseMeal, ['id', 'mealType', 'recipeId', 'servings']);
                    return {
                        ...meal,
                        id: entityId<'meal-plan-meal'>(meal.id),
                        recipeId: entityId<'recipe'>(meal.recipeId),
                        servings: plannedServingsFromStored(meal.servings),
                        mealType: plannedMealTypeFromStored(meal.mealType),
                    };
                }),
            };
        }),
    };
}
