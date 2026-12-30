import { inject, Service } from '@angular/core';
import { catchError, defer, map, type Observable, of } from 'rxjs';

import { RecipeLookupService } from '../../../../shared/api/recipe-lookup.service';
import type { Recipe, RecipeIngredient } from '../../../../shared/models/recipe.data';
import type { RecipeLookup, RecipeLookupIngredient } from '../../../../shared/models/recipe-lookup.data';
import { servingMassFromObservation, type ServingMassResult, UNKNOWN_SERVING_MASS } from './recipe-display-amount';

@Service()
export class RecipeServingWeightService {
    private readonly recipeLookupService = inject(RecipeLookupService);
    private readonly cache = new Map<Recipe['id'], { recipeKey: string; mass: ServingMassResult; revision: number }>();
    private observationRevision = 0;

    /** Read existing weights without starting a lookup for every row in the draft. */
    public availableServingMass(recipe: Recipe): ServingMassResult | null {
        // A saved entry must never inherit a later yield, including a cached one.
        if (recipe.snapshotTotalGrams !== undefined) {
            const grams = recipe.snapshotTotalGrams;
            return servingMassFromObservation(grams !== null && recipe.servings > 0 ? grams / recipe.servings : null);
        }
        if (recipe.id.length === 0) {
            return UNKNOWN_SERVING_MASS;
        }
        const cached = this.cache.get(recipe.id);
        if (cached?.recipeKey === this.recipeWeightKey(recipe)) {
            return cached.mass;
        }
        const grams = this.calculateRecipeWeight(recipe);
        return grams !== null && recipe.servings > 0 ? servingMassFromObservation(grams / recipe.servings) : null;
    }

    public loadServingMass(recipe: Recipe): Observable<ServingMassResult> {
        const available = this.availableServingMass(recipe);
        if (available !== null) {
            if (available.kind === 'known' && recipe.snapshotTotalGrams === undefined && this.cache.get(recipe.id)?.mass !== available) {
                this.storeServingMass(recipe.id, this.recipeWeightKey(recipe), available, ++this.observationRevision);
            }
            return of(available);
        }
        const recipeKey = this.recipeWeightKey(recipe);

        return defer(() => {
            const revision = ++this.observationRevision;
            return this.recipeLookupService.getById(recipe.id).pipe(
                map(fullRecipe => {
                    // The lookup may now refer to another yield. Keep the original quantity in
                    // servings instead of assigning today's mass to a saved or stale snapshot.
                    if (fullRecipe.id !== recipe.id || (fullRecipe.servingRevision ?? null) !== (recipe.servingRevision ?? null)) {
                        return UNKNOWN_SERVING_MASS;
                    }
                    const computedWeight = this.calculateRecipeWeight(fullRecipe);
                    const mass =
                        computedWeight !== null && computedWeight > 0 && fullRecipe.servings > 0
                            ? servingMassFromObservation(computedWeight / fullRecipe.servings)
                            : UNKNOWN_SERVING_MASS;
                    this.storeServingMass(recipe.id, recipeKey, mass, revision);
                    return mass;
                }),
                catchError(() => of(UNKNOWN_SERVING_MASS)),
            );
        });
    }

    private storeServingMass(recipeId: Recipe['id'], recipeKey: string, mass: ServingMassResult, revision: number): void {
        const cached = this.cache.get(recipeId);
        if (cached !== undefined && cached.revision > revision) {
            return;
        }
        this.cache.set(recipeId, { recipeKey, mass, revision });
    }

    private recipeWeightKey(recipe: Recipe): string {
        return JSON.stringify([
            recipe.servingRevision,
            recipe.servings,
            recipe.cookedWeightGrams,
            recipe.steps.flatMap(step =>
                step.ingredients.map(ingredient => [ingredient.amount, ingredient.productBaseUnit?.toString().toUpperCase()]),
            ),
        ]);
    }

    private calculateRecipeWeight(recipe: Recipe | RecipeLookup): number | null {
        const cooked = recipe.cookedWeightGrams;
        if (cooked !== undefined && cooked !== null && Number.isFinite(cooked) && cooked > 0) {
            return cooked;
        }
        if (recipe.steps.length === 0) {
            return null;
        }

        let total = 0;
        for (const step of recipe.steps) {
            for (const ingredient of step.ingredients) {
                const weight = this.calculateIngredientWeight(ingredient);
                if (weight === null) {
                    return null;
                }
                total += weight;
            }
        }

        return total > 0 ? total : null;
    }

    private calculateIngredientWeight(ingredient: RecipeIngredient | RecipeLookupIngredient): number | null {
        const amount = ingredient.amount;
        if (!Number.isFinite(amount) || amount <= 0) {
            return null;
        }

        const unitRaw = ingredient.productBaseUnit?.toString().toUpperCase();
        if (unitRaw === undefined || unitRaw.length === 0) {
            return null;
        }

        if (unitRaw === 'G') {
            return amount;
        }

        return null;
    }
}
