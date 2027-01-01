import { HttpClient, type HttpContext } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { replayableCreate } from 'fd-api/replayable-create';
import { catchError, map, type Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import type { QueryProductsRequestParams } from '../../../shared/api/sdk/generated/api/products.service';
import type { ProductSearchSuggestionHttpResponse } from '../../../shared/api/sdk/generated/model/product-search-suggestion-http-response';
import { createProductsSdk } from '../../../shared/api/sdk/products-sdk';
import { fallbackApiError, rethrowApiError } from '../../../shared/lib/api-error.utils';
import type { PageOf } from '../../../shared/models/page-of.data';
import type {
    CreateProductRequest,
    Product,
    ProductFilters,
    ProductOverview,
    ProductSearchSuggestion,
    UpdateProductRequest,
} from '../../../shared/models/product.data';
import type { ProductId } from '../../../shared/models/semantics/entity-id';
import { PRODUCT_API_LIMITS } from './product-api.tokens';
import { productLanguageRequestOptions } from './product-language-request';
import { productFromSdk, productOverviewFromSdk, productPageFromSdk } from './product-sdk.mapper';

export type ProductOverviewQuery = {
    page: number;
    limit: number;
    filters?: ProductFilters;
    includePublic?: boolean;
    recentLimit?: number;
    favoriteLimit?: number;
    favoritesOnly?: boolean;
    repeatPortionsOnly?: boolean;
};

@Service()
export class ProductService {
    private readonly defaultLimits = inject(PRODUCT_API_LIMITS);
    private readonly translate = inject(TranslateService);
    private readonly http = inject(HttpClient);

    protected readonly baseUrl = environment.apiUrls.products;
    private readonly sdk = createProductsSdk(this.baseUrl, this.http);

    public query(
        page: number,
        limit: number,
        filters?: ProductFilters,
        options: boolean | { includePublic: boolean; context: HttpContext } = true,
    ): Observable<PageOf<Product>> {
        const includePublic = typeof options === 'boolean' ? options : options.includePublic;
        const context = typeof options === 'boolean' ? undefined : options.context;
        return this.readPage({ version: this.sdk.version, page, limit, includePublic, ...this.toProductFilters(filters) }, context);
    }

    public queryByBarcode(barcode: string, page: number, limit: number): Observable<PageOf<Product>> {
        const params = { version: this.sdk.version, page, limit, includePublic: true, barcode };
        return this.readPage(params);
    }

    private readPage(params: QueryProductsRequestParams, context?: HttpContext): Observable<PageOf<Product>> {
        return this.sdk.client.queryProducts(params, 'body', false, productLanguageRequestOptions(this.translate, context)).pipe(
            map(productPageFromSdk),
            catchError((error: unknown) => rethrowApiError('Query products error', error)),
        );
    }

    public getById(id: ProductId): Observable<Product | null> {
        return this.sdk.client
            .getProductById({ version: this.sdk.version, id }, 'body', false, productLanguageRequestOptions(this.translate))
            .pipe(
                map(productFromSdk),
                catchError((error: unknown) => fallbackApiError('Get product error', error, null)),
            );
    }

    public queryOverview(query: ProductOverviewQuery, context?: HttpContext): Observable<ProductOverview> {
        const {
            page,
            limit,
            filters,
            includePublic = true,
            recentLimit = this.defaultLimits.recent,
            favoriteLimit = this.defaultLimits.favorite,
        } = query;
        return this.sdk.client
            .getProductsOverview(
                {
                    version: this.sdk.version,
                    page,
                    limit,
                    includePublic,
                    recentLimit,
                    favoriteLimit,
                    favoritesOnly: query.favoritesOnly,
                    repeatPortionsOnly: query.repeatPortionsOnly,
                    ...this.toProductFilters(filters),
                },
                'body',
                false,
                productLanguageRequestOptions(this.translate, context),
            )
            .pipe(
                map(productOverviewFromSdk),
                catchError((error: unknown) => rethrowApiError('Query product overview error', error)),
            );
    }

    private toProductFilters(
        filters?: ProductFilters,
    ): Pick<QueryProductsRequestParams, 'search' | 'productTypes' | 'caloriesFrom' | 'caloriesTo' | 'hasImage'> {
        const { search: rawSearch, productTypes, caloriesFrom, caloriesTo, hasImage } = filters ?? {};
        const search = rawSearch?.trim();
        return {
            search: search === '' ? undefined : search,
            productTypes: productTypes !== undefined && productTypes.length > 0 ? productTypes.join(',') : undefined,
            caloriesFrom,
            caloriesTo,
            hasImage,
        };
    }

    public getRecent(limit?: number, includePublic = true): Observable<Product[]> {
        return this.sdk.client
            .getRecentProducts(
                { version: this.sdk.version, limit: limit ?? this.defaultLimits.recent, includePublic },
                'body',
                false,
                productLanguageRequestOptions(this.translate),
            )
            .pipe(
                map(products => products.map(productFromSdk)),
                catchError((error: unknown) => fallbackApiError('Get recent products error', error, [])),
            );
    }

    public searchSuggestions(search: string, limit?: number): Observable<ProductSearchSuggestion[]> {
        return this.sdk.client
            .getProductSuggestions({ version: this.sdk.version, search, limit: limit ?? this.defaultLimits.suggestions })
            .pipe(
                map(suggestions => suggestions.map(toProductSuggestion)),
                catchError((error: unknown) => fallbackApiError('Search product suggestions error', error, [])),
            );
    }

    public create(data: CreateProductRequest): Observable<Product> {
        return replayableCreate(idempotencyKey =>
            this.sdk.client.createProduct({ version: this.sdk.version, idempotencyKey, createProductHttpRequest: data }),
        ).pipe(
            map(productFromSdk),
            catchError((error: unknown) => rethrowApiError('Create product error', error)),
        );
    }

    public update(id: ProductId, data: UpdateProductRequest): Observable<Product> {
        return this.sdk.client.updateProduct({ version: this.sdk.version, id, updateProductHttpRequest: data }).pipe(
            map(productFromSdk),
            catchError((error: unknown) => rethrowApiError('Update product error', error)),
        );
    }

    public deleteById(id: ProductId): Observable<void> {
        return this.sdk.client.deleteProduct({ version: this.sdk.version, id }).pipe(
            map(() => {}),
            catchError((error: unknown) => rethrowApiError('Delete product error', error)),
        );
    }

    public duplicate(id: ProductId): Observable<Product> {
        return replayableCreate(idempotencyKey => this.sdk.client.duplicateProduct({ version: this.sdk.version, id, idempotencyKey })).pipe(
            map(productFromSdk),
            catchError((error: unknown) => rethrowApiError('Duplicate product error', error)),
        );
    }
}

function toProductSuggestion(response: ProductSearchSuggestionHttpResponse): ProductSearchSuggestion {
    const { source, name } = response;
    if (typeof name !== 'string' || (source !== 'openFoodFacts' && source !== 'usda')) {
        throw new Error('Product suggestion does not match the supported application model.');
    }
    return { ...response, source, name };
}
