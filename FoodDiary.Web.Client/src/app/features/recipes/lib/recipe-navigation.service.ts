import { Location } from '@angular/common';
import { inject, Service } from '@angular/core';
import { type NavigationExtras, Router } from '@angular/router';

import { getNumberProperty } from '../../../shared/lib/unknown-value.utils';

@Service()
export class RecipeNavigationService {
    private readonly router = inject(Router);
    private readonly location = inject(Location);

    public async navigateToRecipeListAsync(): Promise<void> {
        await this.router.navigate(['/recipes'], this.recipeNavigation('list'));
    }

    public async navigateToRecipeAddAsync(): Promise<void> {
        await this.router.navigate(['/recipes/add'], this.recipeNavigation('editor'));
    }

    public async navigateToRecipeEditAsync(id: string): Promise<void> {
        await this.router.navigate(['/recipes', id, 'edit'], this.recipeNavigation('editor'));
    }

    public async navigateToRecipeCopyAsync(id: string): Promise<void> {
        await this.router.navigate(['/recipes', id, 'copy'], this.recipeNavigation('editor'));
    }

    private recipeNavigation(destination: 'list' | 'editor'): NavigationExtras {
        const recipeScroll = getNumberProperty(this.location.getState(), 'recipeScroll');
        if (recipeScroll === undefined || !Number.isFinite(recipeScroll) || recipeScroll < 0) {
            return { queryParamsHandling: 'preserve' };
        }
        return {
            queryParamsHandling: 'preserve',
            state: { recipeScroll },
            scroll: destination === 'list' ? 'manual' : undefined,
        };
    }
}
