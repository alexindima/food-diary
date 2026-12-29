import { type Recipe, type RecipeStep, RecipeVisibility } from '../../../shared/models/recipe.data';

type RecipePhoto = Pick<RecipeStep, 'images' | 'imageAssetId' | 'imageUrl'>;

export function privateRecipeDraft(source: Recipe): Recipe | null {
    // The edit mapper cannot represent redacted or ambiguous legacy rows. Never silently drop them.
    if (source.steps.some(step => step.ingredients.some(ingredient => ingredient.kind === 'legacy'))) {
        return null;
    }

    const draft: Recipe = {
        ...source,
        revision: null,
        servingRevision: null,
        visibility: RecipeVisibility.Private,
        publicationRevisionId: null,
        publicationStatus: null,
        publicationReason: null,
        usageCount: 0,
        isFavorite: false,
        favoriteRecipeId: null,
    };
    if (source.isOwnedByCurrentUser) {
        return draft;
    }

    // Managed URLs may also occur as plain links in another step or as the cover.
    const managed = new Set<string>();
    for (const photo of [source, ...source.steps]) {
        if (typeof photo.imageAssetId === 'string' && typeof photo.imageUrl === 'string') {
            managed.add(photo.imageUrl);
        }
        for (const image of photo.images ?? []) {
            managed.add(image.imageUrl);
        }
    }
    const externalPhoto = (photo: RecipePhoto): string | null =>
        typeof photo.imageAssetId !== 'string' && typeof photo.imageUrl === 'string' && !managed.has(photo.imageUrl)
            ? photo.imageUrl
            : null;

    return {
        ...draft,
        comment: null,
        imageAssetId: null,
        imageUrl: externalPhoto(source),
        images: [],
        steps: source.steps.map(step => ({ ...step, imageAssetId: null, imageUrl: externalPhoto(step), images: [] })),
    };
}
