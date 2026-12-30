import type { SeoData } from '../../../services/seo.service';
import type { PublicRecipe, PublicRecipeIngredient } from '../models/public-recipe.data';

export function recipeImages(recipe: Pick<PublicRecipe, 'imageUrl' | 'images'>): string[] {
    return distinctImages([recipe.imageUrl, ...recipe.images]);
}

export function scaleIngredient(ingredient: PublicRecipeIngredient, servings: number, originalServings: number): number | null {
    return ingredient.amount === null ? null : (ingredient.amount * servings) / Math.max(1, originalServings);
}

function nonBlank(text: string | null | undefined): string | undefined {
    const trimmed = text?.trim();
    return trimmed === '' ? undefined : trimmed;
}

function distinctImages(images: Array<string | null>): string[] {
    return [...new Set(images.map(nonBlank).filter(url => url !== undefined))];
}

function publishedIngredient(item: PublicRecipeIngredient): string | undefined {
    const name = nonBlank(item.name);
    if (name === undefined || !item.isAvailable) {
        return undefined;
    }
    const numeric =
        item.amount !== null && Number.isFinite(item.amount) && item.amount > 0
            ? [item.amount, nonBlank(item.unit)].join(' ').trim()
            : undefined;
    const amount = nonBlank(item.amountText) ?? numeric;
    return amount === undefined ? name : `${name} — ${amount}`;
}

function known(total: number | null): total is number {
    return total !== null && Number.isFinite(total) && total >= 0;
}

// Match the visible per-serving precision while keeping machine-readable decimal points.
const nutrientFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 1, useGrouping: false });

function incompleteRecipe(recipe: PublicRecipe): boolean {
    return (
        recipe.missingIngredientCount !== 0 ||
        (recipe.missingIngredientNames?.length ?? 0) !== 0 ||
        (recipe.unknownNutrients?.length ?? 0) !== 0
    );
}

function servingNutrition(recipe: PublicRecipe): Record<string, string> | undefined {
    const { servings, totalCalories, totalProteins, totalFats, totalCarbs, totalFiber, totalAlcohol } = recipe;
    if (
        incompleteRecipe(recipe) ||
        !known(totalCalories) ||
        !known(totalProteins) ||
        !known(totalFats) ||
        !known(totalCarbs) ||
        !known(totalFiber) ||
        !known(totalAlcohol)
    ) {
        return undefined;
    }
    const grams = (total: number): string => `${nutrientFormat.format(total / servings)} g`;
    return {
        '@type': 'NutritionInformation',
        calories: `${nutrientFormat.format(totalCalories / servings)} kcal`,
        proteinContent: grams(totalProteins),
        fatContent: grams(totalFats),
        carbohydrateContent: grams(totalCarbs),
        fiberContent: grams(totalFiber),
    };
}

function recipeComposition(recipe: PublicRecipe): Record<string, unknown> {
    const allIngredients = recipe.steps.flatMap(step => step.ingredients);
    const ingredients = allIngredients.map(publishedIngredient).filter(item => item !== undefined);
    const hasYield = Number.isSafeInteger(recipe.servings) && recipe.servings > 0;
    const nutrition =
        hasYield && ingredients.length > 0 && ingredients.length === allIngredients.length ? servingNutrition(recipe) : undefined;
    return {
        ...(hasYield && { recipeYield: String(recipe.servings) }),
        ...(nutrition !== undefined && { nutrition }),
        ...(ingredients.length > 0 && { recipeIngredient: ingredients }),
    };
}

export function publicRecipeSeo(recipe: PublicRecipe): SeoData {
    const images = recipeImages(recipe);
    const author = nonBlank(recipe.authorName);
    const description = nonBlank(recipe.description);
    const instructions = recipe.steps.flatMap(step => {
        const text = nonBlank(step.instruction);
        if (text === undefined) {
            return [];
        }
        const photos = distinctImages(step.images);
        return [{ '@type': 'HowToStep', name: nonBlank(step.title), text, ...(photos.length > 0 && { image: photos }) }];
    });
    return {
        title: recipe.name,
        description: description ?? instructions[0]?.text ?? recipe.name,
        imageUrl: images[0],
        recipeStructuredData: {
            '@type': 'Recipe',
            inLanguage: recipe.language,
            name: recipe.name,
            description,
            ...(author !== undefined && { author: { '@type': 'Person', name: author } }),
            ...(images.length > 0 && { image: images }),
            recipeCategory: recipe.category ?? undefined,
            ...recipeComposition(recipe),
            prepTime: recipe.prepTime === null ? undefined : `PT${recipe.prepTime}M`,
            cookTime: recipe.cookTime === null ? undefined : `PT${recipe.cookTime}M`,
            ...(instructions.length > 0 && { recipeInstructions: instructions }),
        },
    };
}
