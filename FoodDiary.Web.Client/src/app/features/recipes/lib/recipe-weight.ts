import type { Recipe } from '../../../shared/models/recipe.data';

/** Only a measured cooked yield can be converted to a serving weight. */
export function cookedGramsPerServing({ cookedWeightGrams, servings }: Pick<Recipe, 'cookedWeightGrams' | 'servings'>): number | null {
    if (typeof cookedWeightGrams !== 'number' || !Number.isFinite(cookedWeightGrams) || cookedWeightGrams <= 0) {
        return null;
    }
    return Number.isFinite(servings) && servings > 0 ? cookedWeightGrams / servings : null;
}

// Updating a used recipe is limited to its cooked weight, without replacing a pending proposal.
export function canWeighRecipe(recipe: Recipe): boolean {
    return (
        recipe.isOwnedByCurrentUser &&
        (recipe.usageCount === 0 || recipe.publicationStatus === null || recipe.publicationStatus === undefined)
    );
}
