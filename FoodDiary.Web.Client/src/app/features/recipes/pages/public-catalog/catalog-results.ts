import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiCardSurfaceDirective,
    FdUiIconComponent,
    FdUiPaginationComponent,
} from 'fd-ui-kit';

import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { PublicRecipeCardComponent } from '../../components/public-card/public-card';
import { PublicRecipeCardSkeletonComponent } from '../../components/public-card/public-card-skeleton';
import { type CatalogFilters, hasCatalogCriteria } from '../../lib/catalog-filters';
import { type CatalogResults, catalogSections } from '../../lib/catalog-nutrition';
import { PublicCatalogFavoritesFacade } from '../../lib/public-catalog-favorites.facade';
import { normalizeRecipeLanguage } from '../../lib/recipe-language.utils';
import type { PublicRecipe } from '../../models/public-recipe.data';
import { CatalogPagerComponent } from './catalog-pager';
@Component({
    selector: 'fd-catalog-results',
    imports: [
        FdUiCardSurfaceDirective,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        CatalogPagerComponent,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiPaginationComponent,
        PageSkeletonComponent,
        SkeletonComponent,
        PublicRecipeCardComponent,
        PublicRecipeCardSkeletonComponent,
    ],
    templateUrl: './catalog-results.html',
    styleUrl: './catalog-results.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CatalogResultsComponent {
    protected readonly favorites = inject(PublicCatalogFavoritesFacade);
    private readonly catalogQuery = toSignal(inject(ActivatedRoute).queryParams, { requireSync: true });
    public readonly guest = input(false);
    public readonly results = input.required<CatalogResults | null>();
    public readonly loading = input.required<boolean>();
    public readonly failed = input.required<boolean>();
    public readonly addDisabled = input(false);
    public readonly filters = input.required<CatalogFilters>();
    public readonly appLanguage = input.required<string>();
    // History restores the current guest list while copied URLs always identify the recipe alone.
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.loading(), this.results() !== null));
    protected readonly returnState = computed(() =>
        this.guest() ? { catalogQuery: this.catalogQuery(), catalogLocale: this.appLanguage() } : undefined,
    );
    public readonly favoriteRequested = output<PublicRecipe>();
    public readonly portionRequested = output<{ recipe: PublicRecipe; portions: number }>();
    public readonly clearRequested = output();
    public readonly disableMatch = output();
    public readonly showCatalog = output();
    protected readonly empty = computed(() => {
        const data = this.results();
        if (data?.limitedByGoals === true) {
            return {
                title: (data.remaining?.calories ?? 0) > 0 ? 'NO_MATCH' : 'GOAL_REACHED',
                hint: 'NO_MATCH_HINT',
                action: 'SHOW_ALL',
                event: this.disableMatch,
            };
        }
        if (hasCatalogCriteria(this.filters(), normalizeRecipeLanguage(this.appLanguage()))) {
            return { title: 'NO_RESULTS', hint: 'SEARCH_HINT', action: 'CLEAR_FILTERS', event: this.clearRequested };
        }
        return this.filters().saved
            ? { title: 'EMPTY_SAVED', hint: 'SAVED_HINT', action: 'OPEN_CATALOG', event: this.showCatalog }
            : { title: 'NO_RESULTS', hint: 'LANGUAGE_HINT', action: 'ALL_LANGUAGES', event: this.showCatalog };
    });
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
            const count = section.label === 'ALL' ? data.page.totalItems : section.recipes.length;
            return {
                ...section,
                count,
                countKey: `PUBLIC_RECIPES.COUNT_${plural.select(count).toUpperCase()}`,
                label: this.filters().saved && section.label === 'ALL' ? 'FAVORITES' : section.label,
            };
        });
    });
}
