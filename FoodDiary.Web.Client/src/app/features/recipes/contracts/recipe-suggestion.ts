import type { RecipeImportResult } from '../../../shared/models/recipe-import.data';

/** Transient Angular navigation info. Never place the recipe in history state, storage or the URL. */
export class RecipeSuggestion {
    public constructor(
        public readonly owner: string,
        public readonly key: string,
        public readonly draft: RecipeImportResult,
    ) {}
}
