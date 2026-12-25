import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { catchError, concatMap, map, type Observable, of } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { GoalsSdk } from '../../../shared/api/sdk/generated/api/goals.service';
import { createSdkConnection } from '../../../shared/api/sdk/sdk-connection';
import { requireSdkFields } from '../../../shared/api/sdk/sdk-response';
import { UserService } from '../../../shared/api/user.service';
import { fallbackApiError, rethrowApiError } from '../../../shared/lib/api-error.utils';
import type { GoalsResponse, UpdateGoalsRequest } from '../../../shared/models/goals.data';

@Service()
export class GoalsService {
    private readonly userService = inject(UserService);
    private readonly http = inject(HttpClient);

    protected readonly baseUrl = environment.apiUrls.goals;
    private readonly sdk = createSdkConnection(GoalsSdk, this.baseUrl, this.http);

    public getGoals(): Observable<GoalsResponse | null> {
        return this.sdk.client.getGoals({ version: this.sdk.version }).pipe(
            map(response => requireSdkFields(response, ['calorieCyclingEnabled', 'revision'])),
            catchError((error: unknown) => fallbackApiError('Get goals error', error, null)),
        );
    }

    public getGoalsStrict(): Observable<GoalsResponse> {
        return this.sdk.client.getGoals({ version: this.sdk.version }).pipe(
            map(response => requireSdkFields(response, ['calorieCyclingEnabled', 'revision'])),
            catchError((error: unknown) => rethrowApiError('Get goals error', error)),
        );
    }

    public updateGoals(request: UpdateGoalsRequest): Observable<GoalsResponse | null> {
        return this.updateGoalsStrict(request).pipe(catchError((error: unknown) => fallbackApiError('Update goals error', error, null)));
    }

    public updateGoalsStrict({ expectedRevision, ...request }: UpdateGoalsRequest): Observable<GoalsResponse | null> {
        if (expectedRevision === undefined || expectedRevision.trim() === '') {
            return of(null);
        }
        return this.sdk.client.patchGoals({ version: this.sdk.version, expectedRevision, updateGoalsHttpRequest: request }).pipe(
            map(response => requireSdkFields(response, ['calorieCyclingEnabled', 'revision'])),
            concatMap(goals =>
                this.userService.getInfoSilently({ fresh: true }).pipe(
                    map(() => goals),
                    // A profile refresh failure cannot undo a confirmed PATCH or its new revision.
                    catchError(() => of(goals)),
                ),
            ),
        );
    }
}
