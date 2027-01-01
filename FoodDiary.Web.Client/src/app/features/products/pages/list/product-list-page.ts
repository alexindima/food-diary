import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, Injector, input } from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { convertToParamMap } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiCardContentDirective, fdUiCardLoading, FdUiCardSkeletonDirective, FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiSegmentedToggleComponent } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import { ActiveFiltersComponent } from '../../../../components/shared/active-filters/active-filters';
import { ErrorStateComponent } from '../../../../components/shared/error-state/error-state';
import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { devQuery } from '../../../../shared/development/development-input';
import { connectDevelopmentScreen, DevelopmentToolError } from '../../../../shared/development/development-tools';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import type { Product } from '../../../../shared/models/product.data';
import { afterOwnedDialogClosed } from '../../../../shared/ui/after-owned-dialog-closed';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { ProductCatalogComponent } from '../../components/list/product-catalog/product-catalog';
import type { ProductCardViewModel } from '../../components/list/product-list.types';
import { ProductListBaseComponent } from '../../components/list/product-list-base/product-list-base';
import {
    type ProductListEmptyState,
    ProductListEmptyStateComponent,
} from '../../components/list/product-list-sections/product-list-empty-state/product-list-empty-state';
import { ProductListGroupsComponent } from '../../components/list/product-list-sections/product-list-groups/product-list-groups';
import { ProductListOffSectionComponent } from '../../components/list/product-list-sections/product-list-off-section/product-list-off-section';
import { ProductListPaginationComponent } from '../../components/list/product-list-sections/product-list-pagination/product-list-pagination';
import { ProductPortionHistoryComponent } from '../../dialogs/product-portion-history/product-portion-history';
import { OpenFoodFactsSearchFacade } from '../../lib/list/open-food-facts-search.facade';
import { ProductListFacade } from '../../lib/list/product-list.facade';
import { type ProductScope, readProductListQuery } from '../../lib/list/product-list-query';
import { PRODUCT_LIST_QUERY_STATE } from '../../lib/list/product-list-query-state';
import { ProductListRouteStateFacade } from '../../lib/list/product-list-route-state.facade';

@Component({
    selector: 'fd-product-list-page',
    imports: [
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        FormField,
        FdUiFormDirective,
        TranslatePipe,
        FdUiHintDirective,
        FdUiInputComponent,
        FdUiButtonComponent,
        FdUiSegmentedToggleComponent,
        PageSkeletonComponent,
        ProductCatalogComponent,
        ErrorStateComponent,
        PageHeaderComponent,
        PageBodyComponent,
        FdPageContainerDirective,
        ActiveFiltersComponent,
        ProductListGroupsComponent,
        ProductListEmptyStateComponent,
        ProductListOffSectionComponent,
        ProductListPaginationComponent,
    ],
    templateUrl: '../../components/list/product-list-base/product-list-base.html',
    styleUrls: ['./product-list-page.scss', '../../components/list/product-list-base/product-list-base.scss'],
    providers: [
        OpenFoodFactsSearchFacade,
        ProductListFacade,
        ProductListRouteStateFacade,
        { provide: PRODUCT_LIST_QUERY_STATE, useExisting: ProductListRouteStateFacade },
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductListPageComponent extends ProductListBaseComponent {
    private readonly destroyRef = inject(DestroyRef);
    private readonly translate = inject(TranslateService);
    private readonly language = injectCurrentLanguage();
    protected readonly scope = this.productListFacade.scope;
    protected readonly initialLoading = this.productListFacade.initialLoading;
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.productData.isLoading(), !this.initialLoading()));
    protected readonly scopeOptions = computed(() => {
        this.language();
        const count = this.initialLoading() ? '' : ` ${this.favoriteTotalCount().toLocaleString(this.language())}`;
        return [
            { value: 'all', label: this.translate.instant('PRODUCT_LIST.ALL') },
            { value: 'mine', label: this.translate.instant('PRODUCT_LIST.MINE') },
            { value: 'favorites', label: this.translate.instant('PRODUCT_LIST.FAVORITES_TITLE') + count },
        ] satisfies Array<{ value: ProductScope; label: string }>;
    });
    protected readonly repeatItems = computed(() =>
        this.recentProductItems().filter(({ product }) => (product.lastPortionAmount ?? 0) > 0 && product.baseAmount > 0),
    );
    private readonly noFavorites = computed(
        () =>
            this.scope() === 'favorites' &&
            this.favoriteTotalCount() === 0 &&
            !this.hasActiveFilters() &&
            !this.productListFacade.hasSearchValue(),
    );
    protected readonly emptyState = computed<ProductListEmptyState | null>(() => {
        if (this.allProductItems().length > 0 || this.offProducts().length > 0 || this.offLoading() || this.productListFacade.offError()) {
            return null;
        }
        if (this.noFavorites()) {
            return 'favorites';
        }
        return this.isEmptyState() ? 'empty' : 'no-results';
    });
    public readonly favoritesOnly = input<string | string[]>();
    public readonly search = input<string | string[]>();
    public readonly page = input<string | string[]>();
    public readonly onlyMine = input<string | string[]>();
    public readonly types = input<string | string[]>();
    public readonly caloriesFrom = input<string | string[]>();
    public readonly caloriesTo = input<string | string[]>();
    public readonly hasImage = input<string | string[]>();

    protected async changeScopeAsync(scope: ProductScope, tabs: FdUiSegmentedToggleComponent<ProductScope>): Promise<void> {
        if (scope === this.scope()) {
            return;
        }
        const applied = await this.productListFacade.setScopeAsync(scope);
        if (!applied && !this.destroyRef.destroyed && tabs.selectedValue() === scope) {
            tabs.selectedValue.set(this.scope());
        }
    }

    public constructor() {
        super();
        const routeQuery = computed(() =>
            readProductListQuery(
                convertToParamMap({
                    search: this.search() ?? null,
                    page: this.page() ?? null,
                    onlyMine: this.onlyMine() ?? null,
                    favoritesOnly: this.favoritesOnly() ?? null,
                    types: this.types() ?? [],
                    caloriesFrom: this.caloriesFrom() ?? null,
                    caloriesTo: this.caloriesTo() ?? null,
                    hasImage: this.hasImage() ?? null,
                }),
            ),
        );
        inject(ProductListRouteStateFacade).bind(routeQuery);
        const injector = inject(Injector);
        const fields = ['search', 'page', 'onlyMine', 'favoritesOnly', 'types', 'caloriesFrom', 'caloriesTo', 'hasImage'];
        connectDevelopmentScreen({
            kind: 'product-list',
            read: () => ({
                filterFields: fields,
                filters: {
                    search: this.searchValue(),
                    onlyMine: this.onlyMineFilter(),
                    favoritesOnly: this.scope() === 'favorites',
                    types: this.productListFacade.selectedProductTypes(),
                    caloriesFrom: this.caloriesFromFilter(),
                    caloriesTo: this.caloriesToFilter(),
                    hasImage: this.hasImageFilter(),
                },
                page: this.productData.currentPage,
                totalItems: this.productData.totalItems,
                totalPages: this.productData.totalPages,
                provenance: this.productData.provenance(),
                items: this.productData.items().map(product => ({ id: product.id, name: product.name, unit: product.baseUnit })),
                loading: this.productData.isLoading(),
                error: this.errorKey(),
            }),
            setFiltersAsync: async filters => {
                await injector
                    .get(ProductListRouteStateFacade)
                    .writeAsync(readProductListQuery(convertToParamMap(devQuery(filters, fields))));
            },
            openEntityAsync: async id => {
                if (this.productData.isLoading() || !this.productData.items().some(product => product.id === id)) {
                    throw new DevelopmentToolError('ID is not in the current product list.');
                }
                await this.navigationService.navigateToProductEditAsync(id);
            },
        });
    }

    protected openHistory(): void {
        const dialog = this.fdDialogService.open<ProductPortionHistoryComponent, ProductCardViewModel[], Product>(
            ProductPortionHistoryComponent,
            { size: 'sm', data: this.repeatItems() },
        );
        afterOwnedDialogClosed(dialog, this.destroyRef).subscribe(product => {
            if (product !== undefined) {
                this.productListFacade.repeatPortion(product);
            }
        });
    }

    protected override onProductClick(product: Product): void {
        void this.openProductDetailsAsync(product);
    }

    private async openProductDetailsAsync(product: Product): Promise<void> {
        if (await this.productListFacade.handleProductDetailsAsync(product)) {
            this.scrollToTop();
        }
    }
}
