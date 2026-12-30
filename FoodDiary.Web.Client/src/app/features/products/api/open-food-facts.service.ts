import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { catchError, map, type Observable, of } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { OpenFoodFactsSdk } from '../../../shared/api/sdk/generated/api/open-food-facts.service';
import { createSdkConnection } from '../../../shared/api/sdk/sdk-connection';
import { requireSdkFields, sdkOptional } from '../../../shared/api/sdk/sdk-response';
import { rethrowApiError } from '../../../shared/lib/api-error.utils';
import type { OpenFoodFactsProduct } from '../models/open-food-facts.data';
import { OPEN_FOOD_FACTS_SEARCH_LIMIT } from './product-api.tokens';

@Service()
export class OpenFoodFactsService {
    private readonly defaultSearchLimit = inject(OPEN_FOOD_FACTS_SEARCH_LIMIT);
    private readonly http = inject(HttpClient);

    protected readonly baseUrl = environment.apiUrls.openFoodFacts;
    private readonly sdk = createSdkConnection(OpenFoodFactsSdk, this.baseUrl, this.http);

    public searchByBarcode(barcode: string): Observable<OpenFoodFactsProduct | null> {
        return this.sdk.client.getOpenFoodFactsProductsByBarcode({ version: this.sdk.version, barcode }).pipe(
            map(value => sdkOptional(value, item => requireSdkFields(item, ['barcode', 'name']))),
            catchError((error: unknown) =>
                error instanceof HttpErrorResponse && error.status === HTTP_STATUS.NotFound
                    ? of(null)
                    : rethrowApiError('Open Food Facts lookup error', error),
            ),
        );
    }

    public search(query: string, limit?: number): Observable<OpenFoodFactsProduct[]> {
        return this.sdk.client
            .getOpenFoodFactsProducts({ version: this.sdk.version, search: query, limit: limit ?? this.defaultSearchLimit })
            .pipe(
                map(values => values.map(value => requireSdkFields(value, ['barcode', 'name']))),
                catchError((error: unknown) => rethrowApiError('Open Food Facts search error', error)),
            );
    }
}
