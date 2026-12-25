import { HttpClient, HttpContext } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { catchError, map, type Observable } from 'rxjs';

import { environment } from '../../../environments/environment';
import { SKIP_GLOBAL_LOADING } from '../../constants/global-loading-context.tokens';
import { rethrowApiError } from '../lib/api-error.utils';
import { WaistEntriesSdk } from './sdk/generated/api/waist-entries.service';
import { WeightEntriesSdk } from './sdk/generated/api/weight-entries.service';
import { createSdkConnection, sdkRequestOptions } from './sdk/sdk-connection';
import { sdkOptional } from './sdk/sdk-response';

@Service()
export class ProfileMeasurementsService {
    private readonly http = inject(HttpClient);
    private readonly weights = createSdkConnection(WeightEntriesSdk, environment.apiUrls.weights, this.http);
    private readonly waists = createSdkConnection(WaistEntriesSdk, environment.apiUrls.waists, this.http);

    public getLatestWeight(): Observable<number | null> {
        return this.weights.client.getWeightEntriesLatest({ version: this.weights.version }, 'body', false, backgroundRead()).pipe(
            map(value => sdkOptional(value, entry => entry.weightKg ?? null)),
            catchError((error: unknown) => rethrowApiError('Profile weight fetch error', error)),
        );
    }

    public getLatestWaist(): Observable<number | null> {
        return this.waists.client.getWaistEntriesLatest({ version: this.waists.version }, 'body', false, backgroundRead()).pipe(
            map(value => sdkOptional(value, entry => entry.circumferenceCm ?? null)),
            catchError((error: unknown) => rethrowApiError('Profile waist fetch error', error)),
        );
    }
}

function backgroundRead(): { context: HttpContext } {
    return sdkRequestOptions(undefined, new HttpContext().set(SKIP_GLOBAL_LOADING, true));
}
