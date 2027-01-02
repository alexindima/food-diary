import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { catchError, map, type Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { FavoriteProductsSdk } from '../../../shared/api/sdk/generated/api/favorite-products.service';
import { createSdkConnection } from '../../../shared/api/sdk/sdk-connection';
import { sdkPage } from '../../../shared/api/sdk/sdk-response';
import { rethrowApiError } from '../../../shared/lib/api-error.utils';
import type { PageOf } from '../../../shared/models/page-of.data';
import type { FavoriteProduct } from '../../../shared/models/product.data';
import type { FavoriteProductId, ProductId } from '../../../shared/models/semantics/entity-id';
import { productLanguageRequestOptions } from './product-language-request';
import { favoriteProductFromSdk } from './product-sdk.mapper';

const FAVORITE_PAGE_SIZE = 10;

@Service()
export class FavoriteProductService {
    private readonly http = inject(HttpClient);
    private readonly translate = inject(TranslateService);

    protected readonly baseUrl = environment.apiUrls.favoriteProducts;
    private readonly sdk = createSdkConnection(FavoriteProductsSdk, this.baseUrl, this.http);

    public getPage(page: number, limit = FAVORITE_PAGE_SIZE, search = ''): Observable<PageOf<FavoriteProduct>> {
        return this.sdk.client
            .getFavoriteProductsPage(
                { version: this.sdk.version, page, limit, search: search.trim() },
                'body',
                false,
                productLanguageRequestOptions(this.translate),
            )
            .pipe(
                map(result => sdkPage(result, favoriteProductFromSdk)),
                catchError((error: unknown) => rethrowApiError('Get favorite product page error', error)),
            );
    }

    public add(
        productId: ProductId,
        name?: string,
        preferredPortionAmount?: number,
        expectedMeasurementRevision?: number,
    ): Observable<FavoriteProduct> {
        const addFavoriteProductHttpRequest = { productId, name, preferredPortionAmount, expectedMeasurementRevision };
        return this.sdk.client
            .postFavoriteProducts(
                { version: this.sdk.version, addFavoriteProductHttpRequest },
                'body',
                false,
                productLanguageRequestOptions(this.translate),
            )
            .pipe(
                map(favoriteProductFromSdk),
                catchError((error: unknown) => rethrowApiError('Add favorite product error', error)),
            );
    }

    public update(
        id: FavoriteProductId,
        name: string | null,
        preferredPortionAmount: number | null,
        options?: { expectedMeasurementRevision: number; preserveName: boolean },
    ): Observable<FavoriteProduct> {
        const portion = preferredPortionAmount === null ? { resetPreferredPortion: true } : { preferredPortionAmount };
        const updateFavoriteProductHttpRequest = { name, ...portion, ...options };
        return this.sdk.client
            .putFavoriteProductsById(
                { version: this.sdk.version, id, updateFavoriteProductHttpRequest },
                'body',
                false,
                productLanguageRequestOptions(this.translate),
            )
            .pipe(
                map(favoriteProductFromSdk),
                catchError((error: unknown) => rethrowApiError('Update favorite product error', error)),
            );
    }

    public remove(id: FavoriteProductId): Observable<void> {
        return this.sdk.client.deleteFavoriteProductsById({ version: this.sdk.version, id }).pipe(
            map(() => {}),
            catchError((error: unknown) => rethrowApiError('Remove favorite product error', error)),
        );
    }
}
