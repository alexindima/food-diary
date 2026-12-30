import { HttpErrorResponse } from '@angular/common/http';
import { inject, RESPONSE_INIT } from '@angular/core';
import { type ResolveFn, Router } from '@angular/router';
import { HTTP_STATUS } from 'fd-api/http-status';
import { catchError, map, of, switchMap } from 'rxjs';

import { AuthService } from '../../../services/auth.service';
import type { SeoData } from '../../../services/seo.service';
import { LocalizationService } from '../../../shared/i18n/localization.service';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { PublicRecipeService } from '../api/public-recipe.service';
import { publicRecipeSeo } from '../lib/public-recipe.utils';
import type { PublicRecipe } from '../models/public-recipe.data';

export type PublicRecipePageData = SeoData & { recipe: PublicRecipe | null; error: 'not-found' | 'error' | null };

export const publicRecipeResolver: ResolveFn<PublicRecipePageData> = route => {
    const response = inject(RESPONSE_INIT, { optional: true });
    if (response !== null) {
        const headers = new Headers(response.headers);
        headers.set('Cache-Control', 'no-store');
        response.headers = headers;
    }
    // The detail route ends in :id. Its paramMap can also contain a matrix parameter named id.
    const recipeSegment = route.url.at(-1);
    if (recipeSegment === undefined) {
        if (response !== null) {
            response.status = HTTP_STATUS.NotFound;
        }
        return { recipe: null, error: 'not-found', noIndex: true, titleKey: 'PUBLIC_RECIPES.NOT_FOUND' };
    }
    const id = entityId<'recipe'>(recipeSegment.path);
    const auth = inject(AuthService);
    const router = inject(Router);
    const localization = inject(LocalizationService);
    return inject(PublicRecipeService)
        .getById(id)
        .pipe(
            map(recipe => ({ ...publicRecipeSeo(recipe), recipe, error: null })),
            catchError((error: unknown) => {
                // Only the detail endpoint's 404 confirms absence. Host filtering can reject a valid request with 400.
                const notFound = error instanceof HttpErrorResponse && error.status === HTTP_STATUS.NotFound;
                if (response !== null) {
                    response.status = notFound ? HTTP_STATUS.NotFound : HTTP_STATUS.ServiceUnavailable;
                }
                return of<PublicRecipePageData>({
                    recipe: null,
                    error: notFound ? 'not-found' : 'error',
                    noIndex: true,
                    titleKey: notFound ? 'PUBLIC_RECIPES.NOT_FOUND' : 'PUBLIC_RECIPES.ERROR',
                });
            }),
            switchMap(async page => {
                const language = page.recipe?.language;
                if ((language === 'ru' || language === 'en') && !router.navigated && !auth.isAuthenticated()) {
                    await localization.applyInitialContentLanguageAsync(language);
                }
                return page;
            }),
        );
};
