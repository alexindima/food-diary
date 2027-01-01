import { HttpClient, HttpContext } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { map, type Observable, of } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { SKIP_GLOBAL_LOADING } from '../../../constants/global-loading-context.tokens';
import { loadPagedCollection } from '../../../shared/api/load-paged-collection';
import { ClientTasksSdk } from '../../../shared/api/sdk/generated/api/client-tasks.service';
import { clientTaskFromSdk } from '../../../shared/api/sdk/recommendation-sdk.mapper';
import { createSdkConnection, sdkRequestOptions } from '../../../shared/api/sdk/sdk-connection';
import { requireSdkFields } from '../../../shared/api/sdk/sdk-response';
import type { ClientTask, ClientTaskStatus } from '../../../shared/models/dietologist.data';
import type { UtcInstant } from '../../../shared/models/semantics/date-value';
import type { ClientTaskId, MealId, RecommendationId } from '../../../shared/models/semantics/entity-id';
import { PLAN_PAGE_SIZE } from '../lib/recommendation-page-size';

export type TaskFilter = {
    diaryDate?: string;
    archived?: boolean;
    taskId?: ClientTaskId;
    recommendationId?: RecommendationId;
    openOnly?: boolean;
    undatedOnly?: boolean;
    fromUtc?: UtcInstant;
    toUtc?: UtcInstant;
};

export type TaskWeek = { fromUtc: UtcInstant; toUtc: UtcInstant };
export type ClientTaskPlan = {
    nearest: ClientTask | null;
    hasTasks: boolean;
    undated: ClientTask[];
    scheduled: ClientTask[];
};

@Service()
export class ClientTasksService {
    private readonly http = inject(HttpClient);

    protected readonly baseUrl = environment.apiUrls.clientTasks;
    private readonly sdk = createSdkConnection(ClientTasksSdk, this.baseUrl, this.http);

    public getPage(page: number, filter: TaskFilter, limit = PLAN_PAGE_SIZE, options?: { silent: boolean }): Observable<ClientTask[]> {
        return this.sdk.client
            .getClientTasks(
                { version: this.sdk.version, page, limit, ...filter },
                'body',
                false,
                options?.silent === true ? sdkRequestOptions(undefined, new HttpContext().set(SKIP_GLOBAL_LOADING, true)) : undefined,
            )
            .pipe(map(values => values.map(clientTaskFromSdk)));
    }

    public getPlan({ fromUtc, toUtc }: TaskWeek): Observable<ClientTaskPlan> {
        return this.sdk.client.getClientTasksPlan({ version: this.sdk.version, fromUtc, toUtc, limit: PLAN_PAGE_SIZE }).pipe(
            map(value => requireSdkFields(value, ['hasTasks', 'undated', 'scheduled'])),
            map(plan => ({
                nearest: plan.nearest === null || plan.nearest === undefined ? null : clientTaskFromSdk(plan.nearest),
                hasTasks: plan.hasTasks,
                undated: plan.undated.map(clientTaskFromSdk),
                scheduled: plan.scheduled.map(clientTaskFromSdk),
            })),
        );
    }

    public getMyTasks(filter: TaskFilter = {}, firstPage?: ClientTask[]): Observable<ClientTask[]> {
        return loadPagedCollection((page, limit) =>
            page === 1 && firstPage !== undefined ? of(firstPage) : this.getPage(page, filter, limit),
        );
    }

    public changeStatus(
        taskId: ClientTaskId,
        status: Extract<ClientTaskStatus, 'Open' | 'Completed'>,
        change: { mealId?: MealId; expectedStatusChangedAtUtc: UtcInstant | null },
    ): Observable<ClientTask> {
        return this.sdk.client
            .putClientTasksByTaskIdStatus({ version: this.sdk.version, taskId, changeClientTaskStatusHttpRequest: { status, ...change } })
            .pipe(map(clientTaskFromSdk));
    }
}
