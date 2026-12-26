import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { catchError, map, type Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { cycleDayFromSdk, cycleFromSdk, cycleNutritionFromSdk } from '../../../shared/api/sdk/cycle-sdk.mapper';
import { CyclesSdk } from '../../../shared/api/sdk/generated/api/cycles.service';
import { createSdkConnection } from '../../../shared/api/sdk/sdk-connection';
import { requireSdkFields, sdkOptional } from '../../../shared/api/sdk/sdk-response';
import { rethrowApiError } from '../../../shared/lib/api-error.utils';
import type {
    CreateCyclePayload,
    CycleLogDay,
    CycleNutritionSummary,
    CycleResponse,
    UpdateCycleConsentPayload,
    UpdateCycleSettingsPayload,
    UpdateMenstrualEpisodePayload,
    UpsertCycleDayPayload,
    UpsertCycleFactorPayload,
} from '../../../shared/models/cycle.data';
import type { CalendarDate } from '../../../shared/models/semantics/date-value';
import { type CycleProfileId, entityId, type MenstrualEpisodeId } from '../../../shared/models/semantics/entity-id';
import type { CyclePrivacy } from '../models/cycle-privacy';

@Service()
export class CyclesService {
    private readonly http = inject(HttpClient);

    protected readonly baseUrl = environment.apiUrls.cycles;
    private readonly sdk = createSdkConnection(CyclesSdk, this.baseUrl, this.http);

    public getCurrent(): Observable<CycleResponse | null> {
        return this.sdk.client.getCyclesCurrent({ version: this.sdk.version }).pipe(
            map(value => sdkOptional(value, cycleFromSdk)),
            catchError((error: unknown) => rethrowApiError('Cycle fetch error', error)),
        );
    }

    public getPrivacy(): Observable<CyclePrivacy | null> {
        return this.sdk.client.getCyclesPrivacy({ version: this.sdk.version }).pipe(
            map(response =>
                sdkOptional(response, item => {
                    const value = requireSdkFields(item, ['id', 'nutritionInsightsConsentGranted', 'fertilitySignalsConsentGranted']);
                    return {
                        id: entityId<'cycle-profile'>(value.id),
                        nutritionInsightsConsentGranted: value.nutritionInsightsConsentGranted,
                        fertilitySignalsConsentGranted: value.fertilitySignalsConsentGranted,
                    };
                }),
            ),
            catchError((error: unknown) => rethrowApiError('Cycle privacy fetch error', error)),
        );
    }

    public getNutritionSummary(
        dateFrom: CalendarDate,
        dateTo: CalendarDate,
        timeZoneId = new Intl.DateTimeFormat().resolvedOptions().timeZone,
    ): Observable<CycleNutritionSummary | null> {
        return this.sdk.client
            .getCyclesCurrentNutritionSummary({
                version: this.sdk.version,
                dateFrom,
                dateTo,
                timeZoneId,
            })
            .pipe(
                map(value => sdkOptional(value, cycleNutritionFromSdk)),
                catchError((error: unknown) => rethrowApiError('Cycle nutrition summary fetch error', error)),
            );
    }

    public create(payload: CreateCyclePayload): Observable<CycleResponse> {
        return this.sdk.client.postCycles({ version: this.sdk.version, createCycleHttpRequest: payload }).pipe(
            map(cycleFromSdk),
            catchError((error: unknown) => rethrowApiError('Cycle create error', error)),
        );
    }

    public updateSettings(cycleProfileId: CycleProfileId, payload: UpdateCycleSettingsPayload): Observable<CycleResponse> {
        return this.sdk.client
            .putCyclesByCycleProfileIdSettings({ version: this.sdk.version, cycleProfileId, updateCycleSettingsHttpRequest: payload })
            .pipe(
                map(cycleFromSdk),
                catchError((error: unknown) => rethrowApiError('Cycle settings update error', error)),
            );
    }

    public updateConsent(cycleProfileId: CycleProfileId, purpose: number, payload: UpdateCycleConsentPayload): Observable<CycleResponse> {
        return this.sdk.client
            .putCyclesByCycleProfileIdConsentsByPurpose({
                version: this.sdk.version,
                cycleProfileId,
                purpose,
                updateCycleConsentHttpRequest: payload,
            })
            .pipe(
                map(cycleFromSdk),
                catchError((error: unknown) => rethrowApiError('Cycle consent update error', error)),
            );
    }

    public deleteCycle(cycleProfileId: CycleProfileId): Observable<void> {
        return this.sdk.client
            .deleteCyclesByCycleProfileId({ version: this.sdk.version, cycleProfileId })
            .pipe(catchError((error: unknown) => rethrowApiError('Cycle delete error', error)));
    }

    public upsertDay(cycleProfileId: CycleProfileId, payload: UpsertCycleDayPayload): Observable<CycleLogDay> {
        return this.sdk.client
            .putCyclesByCycleProfileIdDays({
                version: this.sdk.version,
                cycleProfileId,
                upsertCycleDayHttpRequest: payload,
            })
            .pipe(
                map(cycleDayFromSdk),
                catchError((error: unknown) => rethrowApiError('Cycle day upsert error', error)),
            );
    }

    public clearDay(cycleProfileId: CycleProfileId, date: CalendarDate): Observable<void> {
        return this.sdk.client
            .deleteCyclesByCycleProfileIdDays({ version: this.sdk.version, cycleProfileId, date })
            .pipe(catchError((error: unknown) => rethrowApiError('Cycle day clear error', error)));
    }

    public confirmPeriodStart(cycleProfileId: CycleProfileId, date: CalendarDate): Observable<CycleResponse> {
        return this.sdk.client
            .putCyclesByCycleProfileIdPeriodStart({ version: this.sdk.version, cycleProfileId, confirmPeriodStartHttpRequest: { date } })
            .pipe(
                map(cycleFromSdk),
                catchError((error: unknown) => rethrowApiError('Period start confirmation error', error)),
            );
    }

    public updateMenstrualEpisode(
        cycleProfileId: CycleProfileId,
        menstrualEpisodeId: MenstrualEpisodeId,
        payload: UpdateMenstrualEpisodePayload,
    ): Observable<CycleResponse> {
        return this.sdk.client
            .putCyclesByCycleProfileIdMenstrualEpisodesByMenstrualEpisodeId({
                version: this.sdk.version,
                cycleProfileId,
                menstrualEpisodeId,
                updateMenstrualEpisodeHttpRequest: payload,
            })
            .pipe(
                map(cycleFromSdk),
                catchError((error: unknown) => rethrowApiError('Menstrual episode update error', error)),
            );
    }

    public deleteMenstrualEpisode(cycleProfileId: CycleProfileId, menstrualEpisodeId: MenstrualEpisodeId): Observable<CycleResponse> {
        return this.sdk.client
            .deleteCyclesByCycleProfileIdMenstrualEpisodesByMenstrualEpisodeId({
                version: this.sdk.version,
                cycleProfileId,
                menstrualEpisodeId,
            })
            .pipe(
                map(cycleFromSdk),
                catchError((error: unknown) => rethrowApiError('Menstrual episode delete error', error)),
            );
    }

    public upsertFactor(cycleProfileId: CycleProfileId, payload: UpsertCycleFactorPayload): Observable<CycleResponse> {
        return this.sdk.client
            .putCyclesByCycleProfileIdFactors({ version: this.sdk.version, cycleProfileId, upsertCycleFactorHttpRequest: payload })
            .pipe(
                map(cycleFromSdk),
                catchError((error: unknown) => rethrowApiError('Cycle factor upsert error', error)),
            );
    }
}
