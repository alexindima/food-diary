import { DestroyRef, inject, Injectable } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom, merge, type Observable, takeUntil } from 'rxjs';

import { AuthService } from '../../../services/auth.service';
import { SessionEventsService } from '../../../shared/auth/session-events.service';
import type { PageOf } from '../../../shared/models/page-of.data';
import type { RecipeId } from '../../../shared/models/semantics/entity-id';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { QuickMealService } from '../../meals/contracts/quick-meal';
import { FavoriteRecipeService } from '../api/favorite-recipe.service';
import { PublicRecipeService } from '../api/public-recipe.service';
import { RecipeService } from '../api/recipe.service';
import type { PublicRecipe, PublicRecipeFilters } from '../models/public-recipe.data';

type DraftSelection = { revision: string | undefined; isCurrent: () => boolean };

@Injectable()
export class PublicRecipesFacade {
    private readonly api = inject(PublicRecipeService);
    private readonly recipes = inject(RecipeService);
    private readonly favorites = inject(FavoriteRecipeService);
    private readonly quickMeal = inject(QuickMealService);
    private readonly auth = inject(AuthService);
    private readonly session = inject(SessionEventsService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly sessionChanged = merge(
        this.session.sessionEnded$,
        this.session.authenticated$,
        this.session.localSessionInvalidating$,
    );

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

    public async addToDiaryAsync(id: RecipeId, servings = 1, selection?: DraftSelection): Promise<'added' | 'changed'> {
        const owner = this.auth.getUserId();
        if (owner === null) {
            throw new Error('Session required');
        }
        const recipe = await firstValueFrom(
            this.recipes.getById(id).pipe(takeUntil(this.sessionChanged), takeUntilDestroyed(this.destroyRef)),
            { defaultValue: null },
        );
        if (recipe?.id !== id || !this.isCurrentDraft(owner, selection)) {
            throw new Error('Recipe unavailable');
        }
        const revision = selection?.revision;
        if (Boolean(revision) && revision !== recipe.servingRevision) {
            return 'changed';
        }
        if (!this.quickMeal.addRecipe(recipe, servings)) {
            throw new Error('Recipe amount rejected');
        }
        return 'added';
    }

    private isCurrentDraft(owner: string, selection?: DraftSelection): boolean {
        return !this.destroyRef.destroyed && this.auth.getUserId() === owner && selection?.isCurrent() !== false;
    }
}
