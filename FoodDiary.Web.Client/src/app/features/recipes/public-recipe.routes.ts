import { inject, type Type } from '@angular/core';
import type { CanActivateFn, Routes } from '@angular/router';

import { publicSiteLocale } from '../../config/public-site-paths';
import { AuthService } from '../../services/auth.service';
import { LocalizationService } from '../../shared/i18n/localization.service';
import { publicRecipeResolver } from './resolvers/public-recipe.resolver';

const catalogLocaleAsync: CanActivateFn = async (_route, state) => {
    if (!inject(AuthService).isAuthenticated()) {
        const localization = inject(LocalizationService);
        await localization.applyLanguagePreferenceAsync(publicSiteLocale(state.url));
        await localization.loadApplicationTranslationsAsync();
    }
    return true;
};

export default [
    {
        path: '',
        canActivate: [catalogLocaleAsync],
        loadComponent: async (): Promise<Type<unknown>> =>
            import('./pages/public-catalog/public-catalog').then(m => m.PublicRecipeCatalogComponent),
    },
    {
        path: ':id',
        resolve: { seo: publicRecipeResolver },
        runGuardsAndResolvers: 'always',
        loadComponent: async (): Promise<Type<unknown>> =>
            import('./pages/public-detail/public-detail').then(m => m.PublicRecipeDetailComponent),
    },
] satisfies Routes;
