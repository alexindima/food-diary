import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { replayableCreate } from 'fd-api/replayable-create';
import { catchError, EMPTY, expand, map, type Observable, reduce } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { ShoppingListsSdk } from '../../../shared/api/sdk/generated/api/shopping-lists.service';
import { createSdkConnection } from '../../../shared/api/sdk/sdk-connection';
import { sdkOptional } from '../../../shared/api/sdk/sdk-response';
import { shoppingListFromSdk, shoppingOverviewFromSdk, shoppingSummaryFromSdk } from '../../../shared/api/sdk/shopping-sdk.mapper';
import { fallbackApiError, rethrowApiError } from '../../../shared/lib/api-error.utils';
import type { ShoppingListId } from '../../../shared/models/semantics/entity-id';
import type {
    ShoppingList,
    ShoppingListCreateDto,
    ShoppingListOverview,
    ShoppingListSummary,
    ShoppingListUpdateDto,
} from '../../../shared/models/shopping-list.data';

const DEFAULT_PAGE_SIZE = 20;

const SELECTION_PAGE_SIZE = 50;
const NOT_FOUND_STATUS = 404;

export function isMissingShoppingList(error: unknown): boolean {
    if (!(error instanceof HttpErrorResponse) || error.status !== NOT_FOUND_STATUS) {
        return false;
    }
    const body: unknown = error.error;
    return body === null || typeof body !== 'object' || !('code' in body) || body.code === 'ShoppingList.NotFound';
}

@Service()
export class ShoppingListService {
    private readonly http = inject(HttpClient);

    protected readonly baseUrl = environment.apiUrls.shoppingLists;
    private readonly sdk = createSdkConnection(ShoppingListsSdk, this.baseUrl, this.http);

    public getOverview(): Observable<ShoppingListOverview> {
        return this.sdk.client.getShoppingListsOverview({ version: this.sdk.version }).pipe(map(shoppingOverviewFromSdk));
    }

    public getCurrent(): Observable<ShoppingList | null> {
        return this.sdk.client.getShoppingListsCurrent({ version: this.sdk.version }).pipe(
            map(value => sdkOptional(value, shoppingListFromSdk)),
            catchError((error: unknown) => fallbackApiError('Get current shopping list error', error, null)),
        );
    }

    public getPage(page = 1, search = ''): Observable<ShoppingListSummary[]> {
        return this.requestPage(page, DEFAULT_PAGE_SIZE, search).pipe(
            catchError((error: unknown) => rethrowApiError('Get shopping lists error', error)),
        );
    }

    public getSelectionPage(): Observable<ShoppingListSummary[]> {
        return this.requestPage(1, SELECTION_PAGE_SIZE).pipe(
            expand((items, index) => (items.length === SELECTION_PAGE_SIZE ? this.requestPage(index + 2, SELECTION_PAGE_SIZE) : EMPTY)),
            reduce((allItems, items) => [...allItems, ...items], [] as ShoppingListSummary[]),
        );
    }

    public getById(id: ShoppingListId): Observable<ShoppingList | null> {
        return this.sdk.client.getShoppingListsById({ version: this.sdk.version, id }).pipe(
            map(value => sdkOptional(value, shoppingListFromSdk)),
            catchError((error: unknown) =>
                isMissingShoppingList(error)
                    ? rethrowApiError('Get shopping list error', error)
                    : fallbackApiError('Get shopping list error', error, null),
            ),
        );
    }

    public create(data: ShoppingListCreateDto, key?: string): Observable<ShoppingList> {
        return replayableCreate(
            idempotencyKey =>
                this.sdk.client.postShoppingLists({ version: this.sdk.version, idempotencyKey, createShoppingListHttpRequest: data }),
            key,
        ).pipe(
            map(shoppingListFromSdk),
            catchError((error: unknown) => rethrowApiError('Create shopping list error', error)),
        );
    }

    public append(
        id: ShoppingListId,
        expectedRevision: string,
        items: Array<{ name: string; amountText: string | null }>,
        key: string,
    ): Observable<ShoppingList> {
        return replayableCreate(
            idempotencyKey =>
                this.sdk.client.postShoppingListsByIdAppend({
                    version: this.sdk.version,
                    id,
                    idempotencyKey,
                    appendShoppingListItemsHttpRequest: { expectedRevision, items },
                }),
            key,
        ).pipe(
            map(shoppingListFromSdk),
            catchError((error: unknown) => rethrowApiError('Append shopping items error', error)),
        );
    }

    public update(id: ShoppingListId, data: ShoppingListUpdateDto): Observable<ShoppingList> {
        return this.sdk.client.patchShoppingListsById({ version: this.sdk.version, id, updateShoppingListHttpRequest: data }).pipe(
            map(shoppingListFromSdk),
            catchError((error: unknown) => rethrowApiError('Update shopping list error', error)),
        );
    }

    public deleteById(id: ShoppingListId): Observable<void> {
        return this.sdk.client.deleteShoppingListsById({ version: this.sdk.version, id }).pipe(
            map(() => {}),
            catchError((error: unknown) => rethrowApiError('Delete shopping list error', error)),
        );
    }

    private requestPage(page: number, limit: number, search?: string): Observable<ShoppingListSummary[]> {
        return this.sdk.client
            .getShoppingListsPage({ version: this.sdk.version, page, limit, search })
            .pipe(map(values => values.map(shoppingSummaryFromSdk)));
    }
}
