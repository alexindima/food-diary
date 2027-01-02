import { inject, Injectable } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';

import type { PageOf } from '../../../shared/models/page-of.data';
import type { RecipeId } from '../../../shared/models/semantics/entity-id';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { FavoriteRecipeService } from '../api/favorite-recipe.service';
import { PublicRecipeService } from '../api/public-recipe.service';
import type { PublicRecipe, PublicRecipeFilters } from '../models/public-recipe.data';

@Injectable()
export class PublicRecipesFacade {
    private readonly api = inject(PublicRecipeService);
    private readonly favorites = inject(FavoriteRecipeService);

    public query(filters: PublicRecipeFilters): Observable<PageOf<PublicRecipe>> {
        return this.api.query(filters);
    }

    public getCategories(search: string, language?: string): Observable<string[]> {
        return this.api.getCategories(search, language);
    }

    public isFavorite(id: RecipeId): Observable<boolean> {
        return this.favorites.isFavorite(id);
    }

    public async saveAsync(recipe: PublicRecipe): Promise<void> {
        await firstValueFrom(this.favorites.add(entityId<'recipe'>(recipe.id), recipe.name));
    }
}
