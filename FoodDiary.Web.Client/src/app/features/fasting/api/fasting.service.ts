import { inject, Service } from '@angular/core';
import { replayableCreate } from 'fd-api/replayable-create';
import { catchError, defer, map, type Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { fastingOverviewFromSdk, fastingSessionFromSdk } from '../../../shared/api/sdk/fasting-sdk.mapper';
import { FastingSdk } from '../../../shared/api/sdk/generated/api/fasting.service';
import { createSdkConnection } from '../../../shared/api/sdk/sdk-connection';
import { sdkPage } from '../../../shared/api/sdk/sdk-response';
import { rethrowApiError } from '../../../shared/lib/api-error.utils';
import type {
    ExtendFastingPayload,
    FastingHistoryQuery,
    FastingOverview,
    FastingSession,
    ReduceFastingTargetPayload,
    UpdateFastingCheckInPayload,
} from '../../../shared/models/fasting.data';
import type { PageOf } from '../../../shared/models/page-of.data';
import type { FastingStartIntent } from '../models/fasting-start-intent';
import { FASTING_API_LIMITS } from './fasting-api.tokens';
import { fastingStartToSdk } from './fasting-start-sdk.mapper';

type DurationSnapshot = Pick<FastingSession, 'id' | 'durationRevision'>;

@Service()
export class FastingService {
    private readonly defaultLimits = inject(FASTING_API_LIMITS);
    private readonly http = inject(HttpClient);

    protected readonly baseUrl = environment.apiUrls.fasting;
    private readonly sdk = createSdkConnection(FastingSdk, this.baseUrl, this.http);

    public start(intent: FastingStartIntent, start?: Date): Observable<FastingSession | null> {
        const payload = { ...fastingStartToSdk(intent), ...(start !== undefined ? { startedAtUtc: start.toISOString() } : {}) };
        let submitted = false;
        return replayableCreate(idempotencyKey =>
            defer(() => {
                // A retry can return the original receipt after that session ended. Only an overview can confirm the current session.
                const retry = submitted;
                submitted = true;
                return this.sdk.client
                    .postFastingStart({ version: this.sdk.version, idempotencyKey, startFastingHttpRequest: payload })
                    .pipe(
                        map(fastingSessionFromSdk),
                        map(session => (retry ? null : session)),
                    );
            }),
        ).pipe(catchError((error: unknown) => rethrowApiError('Start fasting error', error)));
    }

    public end(session: DurationSnapshot): Observable<FastingSession> {
        return this.sdk.client
            .putFastingEnd({
                version: this.sdk.version,
                expectedSessionId: session.id,
                expectedDurationRevision: session.durationRevision,
            })
            .pipe(
                map(fastingSessionFromSdk),
                catchError((error: unknown) => rethrowApiError('End fasting error', error)),
            );
    }

    public extend(payload: ExtendFastingPayload, session: DurationSnapshot): Observable<FastingSession> {
        return this.sdk.client
            .putFastingCurrentDuration({
                version: this.sdk.version,
                extendActiveFastingHttpRequest: payload,
                expectedSessionId: session.id,
                expectedDurationRevision: session.durationRevision,
            })
            .pipe(
                map(fastingSessionFromSdk),
                catchError((error: unknown) => rethrowApiError('Extend fasting error', error)),
            );
    }

    public reduceTarget(payload: ReduceFastingTargetPayload, session: DurationSnapshot): Observable<FastingSession> {
        return this.sdk.client
            .putFastingCurrentDurationReduce({
                version: this.sdk.version,
                reduceActiveFastingTargetHttpRequest: payload,
                expectedSessionId: session.id,
                expectedDurationRevision: session.durationRevision,
            })
            .pipe(
                map(fastingSessionFromSdk),
                catchError((error: unknown) => rethrowApiError('Reduce fasting target error', error)),
            );
    }

    public updateCheckIn(
        payload: UpdateFastingCheckInPayload,
        expectedSessionId: FastingSession['id'],
        expectedCheckInCount: number,
    ): Observable<FastingSession> {
        return this.sdk.client
            .putFastingCurrentCheckIn({
                version: this.sdk.version,
                updateFastingCheckInHttpRequest: payload,
                expectedSessionId,
                expectedCheckInCount,
            })
            .pipe(
                map(fastingSessionFromSdk),
                catchError((error: unknown) => rethrowApiError('Update fasting check-in error', error)),
            );
    }

    public skipCyclicDay(expectedSessionId: FastingSession['id']): Observable<FastingSession> {
        return this.sdk.client.putFastingCurrentSkipDay({ version: this.sdk.version, expectedSessionId }).pipe(
            map(fastingSessionFromSdk),
            catchError((error: unknown) => rethrowApiError('Skip cyclic day error', error)),
        );
    }

    public postponeCyclicDay(expectedSessionId: FastingSession['id']): Observable<FastingSession> {
        return this.sdk.client.putFastingCurrentPostponeDay({ version: this.sdk.version, expectedSessionId }).pipe(
            map(fastingSessionFromSdk),
            catchError((error: unknown) => rethrowApiError('Postpone cyclic day error', error)),
        );
    }

    public getOverview(): Observable<FastingOverview> {
        return this.sdk.client.getFastingOverview({ version: this.sdk.version }).pipe(
            map(fastingOverviewFromSdk),
            catchError((error: unknown) => rethrowApiError('Get fasting overview error', error)),
        );
    }

    public getOverviewStrict(): Observable<FastingOverview> {
        return this.getOverview();
    }

    public getHistory(query: FastingHistoryQuery): Observable<PageOf<FastingSession>> {
        return this.sdk.client
            .getFastingHistory({
                version: this.sdk.version,
                sessionId: query.sessionId,
                from: query.from,
                to: query.to,
                page: query.page ?? 1,
                limit: query.limit ?? this.defaultLimits.historyPageSize,
            })
            .pipe(
                map(value => sdkPage(value, fastingSessionFromSdk)),
                catchError((error: unknown) => rethrowApiError('Get fasting history error', error)),
            );
    }
}
import { HttpClient } from '@angular/common/http';
