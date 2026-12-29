import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent, FdUiLoaderComponent, FdUiPaginationComponent } from 'fd-ui-kit';

import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { PublicRecipeCardComponent } from '../../components/public-card/public-card';
import { PublicRecipeCardSkeletonComponent } from '../../components/public-card/public-card-skeleton';
import type { CatalogFilters } from '../../lib/catalog-filters';
import { type CatalogResults, catalogSections } from '../../lib/catalog-nutrition';
import { PublicCatalogFavoritesFacade } from '../../lib/public-catalog-favorites.facade';
import type { PublicRecipe } from '../../models/public-recipe.data';
@Component({
    selector: 'fd-catalog-results',
    imports: [
        DecimalPipe,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiLoaderComponent,
        FdUiPaginationComponent,
        PageSkeletonComponent,
        PublicRecipeCardComponent,
        PublicRecipeCardSkeletonComponent,
    ],
    templateUrl: './catalog-results.html',
    styleUrl: './catalog-results.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CatalogResultsComponent {
    protected readonly favorites = inject(PublicCatalogFavoritesFacade);
    public readonly results = input.required<CatalogResults | null>();
    public readonly loading = input.required<boolean>();
    public readonly failed = input.required<boolean>();
    public readonly allowAdd = input.required<boolean>();
    public readonly filters = input.required<CatalogFilters>();
    public readonly appLanguage = input.required<string>();
    public readonly favoriteRequested = output<PublicRecipe>();
    public readonly portionRequested = output<{ recipe: PublicRecipe; portions: number }>();
    public readonly clearRequested = output<boolean>();
    public readonly pageChanged = output<number>();
    public readonly retryRequested = output();
    protected readonly sections = computed(() => {
        const data = this.results();
        if (data === null) {
            return [];
        }
        const sections = catalogSections(data);
        const plural = new Intl.PluralRules(this.appLanguage());
        return sections.map(section => {
            const count = sections.length === 1 && section.label !== 'PROTEIN' ? data.page.totalItems : section.recipes.length;
            return {
                ...section,
                count,
                countKey: `PUBLIC_RECIPES.COUNT_${plural.select(count).toUpperCase()}`,
                label: this.filters().saved && section.label === 'ALL' ? 'FAVORITES' : section.label,
            };
        });
    });
}
