import type { Recipe } from '../../../shared/models/recipe.data';

// Updating a used recipe is limited to its cooked weight, without replacing a pending proposal.
export function canWeighRecipe(recipe: Recipe): boolean {
    return (
        recipe.isOwnedByCurrentUser &&
        (recipe.usageCount === 0 || recipe.publicationStatus === null || recipe.publicationStatus === undefined)
    );
}
