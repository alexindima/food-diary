import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { map, type Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { AdminFeaturesSdk } from '../../../shared/api/sdk/generated/api/admin-features.service';
import type { AdminFeatureHttpResponse } from '../../../shared/api/sdk/generated/model/admin-feature-http-response';
import { createSdkConnection } from '../../../shared/api/sdk/sdk-connection';
import { requireSdkFields, sdkEnum } from '../../../shared/api/sdk/sdk-response';
import { type AdminFeature, FEATURE_MODES, type FeatureMode } from '../models/admin-feature';

function featureFromSdk(response: AdminFeatureHttpResponse): AdminFeature {
    const value = requireSdkFields(response, ['key', 'nameEn', 'nameRu', 'descriptionEn', 'descriptionRu', 'mode', 'readyForRemoval']);
    return { ...value, mode: sdkEnum(value.mode, FEATURE_MODES) };
}

@Service()
export class AdminFeaturesService {
    private readonly http = inject(HttpClient);
    private readonly sdk = createSdkConnection(AdminFeaturesSdk, environment.apiUrls.auth, this.http);

    public getFeatures(): Observable<AdminFeature[]> {
        return this.sdk.client.getAdminFeatures({ version: this.sdk.version }).pipe(map(items => items.map(featureFromSdk)));
    }

    public setMode(key: string, mode: FeatureMode): Observable<AdminFeature> {
        return this.sdk.client
            .putAdminFeaturesByKey({ version: this.sdk.version, key, adminFeatureModeHttpRequest: { mode } })
            .pipe(map(featureFromSdk));
    }
}
