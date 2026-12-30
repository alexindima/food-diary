import { type Recipe, RECIPE_PUBLICATION_STATUSES, RecipeVisibility } from '../../models/recipe.data';
import { RECIPE_CATEGORIES } from '../../models/recipe-category';
import { recipeIngredientFromStored } from '../../models/recipe-ingredient';
import type { RecipeLookup } from '../../models/recipe-lookup.data';
import { utcInstant } from '../../models/semantics/date-value';
import { entityId, optionalEntityId } from '../../models/semantics/entity-id';
import type { RecipeHttpResponse } from './generated/model/recipe-http-response';
import { requireSdkFields, sdkEnum, sdkOptional } from './sdk-response';

export function recipeFromSdk(response: RecipeHttpResponse): Recipe {
    const value = requireSdkFields(response, [
        'id',
        'name',
        'servings',
        'visibility',
        'usageCount',
        'createdAt',
        'isOwnedByCurrentUser',
        'isNutritionAutoCalculated',
        'steps',
    ]);
    return {
        ...value,
        language: value.language ?? undefined,
        visibility: sdkEnum(value.visibility, Object.values(RecipeVisibility)),
        publicationStatus:
            value.publicationStatus === undefined
                ? undefined
                : sdkOptional(value.publicationStatus, status => sdkEnum(status, RECIPE_PUBLICATION_STATUSES)),
        category: value.category === undefined ? undefined : sdkOptional(value.category, category => sdkEnum(category, RECIPE_CATEGORIES)),
        qualityGrade:
            value.qualityGrade === undefined
                ? undefined
                : sdkOptional(value.qualityGrade, grade => sdkEnum(grade, ['green', 'yellow', 'red'] as const)),
        images: value.images?.map(image => requireSdkFields(image, ['imageAssetId', 'imageUrl'])),
        steps: value.steps.map(stepResponse => {
            const step = requireSdkFields(stepResponse, ['id', 'stepNumber', 'instruction', 'ingredients']);
            return {
                ...step,
                images: step.images?.map(image => requireSdkFields(image, ['imageAssetId', 'imageUrl'])),
                ingredients: step.ingredients.map(ingredient => recipeIngredientFromStored(requireSdkFields(ingredient, ['id', 'amount']))),
            };
        }),

        id: entityId<'recipe'>(value.id),
        imageAssetId: optionalEntityId<'image-asset'>(value.imageAssetId),
        createdAt: utcInstant(value.createdAt),
        favoriteRecipeId: optionalEntityId<'favorite-recipe'>(value.favoriteRecipeId),
    };
}

/** Serving-mass lookup needs only this published subset of the recipe. */
export function recipeLookupFromSdk(response: RecipeHttpResponse): RecipeLookup {
    const value = requireSdkFields(response, ['id', 'servings', 'steps']);
    return {
        id: entityId<'recipe'>(value.id),
        servings: value.servings,
        cookedWeightGrams: value.cookedWeightGrams,
        servingRevision: value.servingRevision,
        steps: value.steps.map(step => ({
            ingredients: requireSdkFields(step, ['ingredients']).ingredients.map(ingredient => ({
                amount: requireSdkFields(ingredient, ['amount']).amount,
                productBaseUnit: ingredient.productBaseUnit ?? null,
            })),
        })),
    };
}
