import { HttpClient, HttpContext } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { replayableCreate } from 'fd-api/replayable-create';
import { catchError, map, type Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { SKIP_GLOBAL_LOADING } from '../../../constants/global-loading-context.tokens';
import { HydrationSdk } from '../../../shared/api/sdk/generated/api/hydration.service';
import type { HydrationEntryHttpResponse } from '../../../shared/api/sdk/generated/model/hydration-entry-http-response';
import { createSdkConnection, sdkRequestOptions } from '../../../shared/api/sdk/sdk-connection';
import { requireSdkFields } from '../../../shared/api/sdk/sdk-response';
import { fallbackApiError, rethrowApiError } from '../../../shared/lib/api-error.utils';
import type { CreateHydrationEntryPayload, HydrationDaily, HydrationEntry } from '../../../shared/models/hydration.data';
import { type CalendarDate, calendarDate, utcInstant } from '../../../shared/models/semantics/date-value';
import type { HydrationEntryId } from '../../../shared/models/semantics/entity-id';
import { entityId } from '../../../shared/models/semantics/entity-id';

@Service()
export class HydrationService {
    private readonly http = inject(HttpClient);

    protected readonly baseUrl = environment.apiUrls.hydration;
    private readonly sdk = createSdkConnection(HydrationSdk, this.baseUrl, this.http);

    public getDaily(dateUtc: Date): Observable<HydrationDaily> {
        const date = this.toCalendarDate(dateUtc);
        return this.sdk.client.getHydrationDaily({ version: this.sdk.version, dateUtc: date }).pipe(
            map(response => {
                const value = requireSdkFields(response, ['dateUtc', 'totalMl']);
                return { ...value, dateUtc: calendarDate(value.dateUtc), goalMl: response.goalMl ?? null };
            }),
            catchError((error: unknown) =>
                fallbackApiError('Hydration daily fetch error', error, {
                    dateUtc: calendarDate(date),
                    totalMl: 0,
                    goalMl: null,
                }),
            ),
        );
    }

    public getEntries(dateUtc: Date): Observable<HydrationEntry[]> {
        return this.requestEntries(this.toCalendarDate(dateUtc)).pipe(
            catchError((error: unknown) => fallbackApiError('Hydration entries fetch error', error, [])),
        );
    }

    public getEntriesUtc(dateUtc: CalendarDate): Observable<HydrationEntry[]> {
        const context = new HttpContext().set(SKIP_GLOBAL_LOADING, true);
        return this.requestEntries(dateUtc, context).pipe(
            catchError((error: unknown) => rethrowApiError('Hydration entries fetch error', error)),
        );
    }

    private requestEntries(dateUtc: string, context?: HttpContext): Observable<HydrationEntry[]> {
        return this.sdk.client
            .getHydration({ version: this.sdk.version, dateUtc }, 'body', false, sdkRequestOptions(undefined, context))
            .pipe(map(entries => entries.map(hydrationEntryFromSdk)));
    }

    public addEntry(amountMl: number, timestampUtc: Date = new Date(), key?: string): Observable<HydrationEntry> {
        const payload: CreateHydrationEntryPayload = {
            amountMl,
            timestampUtc: timestampUtc.toISOString(),
        };

        return replayableCreate(
            idempotencyKey =>
                this.sdk.client.postHydration({ version: this.sdk.version, idempotencyKey, createHydrationEntryHttpRequest: payload }),
            key,
        ).pipe(
            map(hydrationEntryFromSdk),
            catchError((error: unknown) => rethrowApiError('Create hydration entry error', error)),
        );
    }

    private toCalendarDate(date: Date): string {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    public deleteEntry(id: HydrationEntryId): Observable<void> {
        return this.sdk.client
            .deleteHydrationById({ version: this.sdk.version, id })
            .pipe(catchError((error: unknown) => rethrowApiError('Delete hydration entry error', error)));
    }
}

function hydrationEntryFromSdk(response: HydrationEntryHttpResponse): HydrationEntry {
    const value = requireSdkFields(response, ['id', 'timestampUtc', 'amountMl']);
    return { ...value, id: entityId<'hydration-entry'>(value.id), timestampUtc: utcInstant(value.timestampUtc) };
}
