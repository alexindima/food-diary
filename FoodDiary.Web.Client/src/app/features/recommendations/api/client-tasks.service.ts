import { HttpClient, HttpContext } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { map, type Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { SKIP_GLOBAL_LOADING } from '../../../constants/global-loading-context.tokens';
import { loadPagedCollection } from '../../../shared/api/load-paged-collection';
import { ClientTasksSdk } from '../../../shared/api/sdk/generated/api/client-tasks.service';
import { clientTaskFromSdk } from '../../../shared/api/sdk/recommendation-sdk.mapper';
import { createSdkConnection, sdkRequestOptions } from '../../../shared/api/sdk/sdk-connection';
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

    public getMyTasks(filter: TaskFilter = {}): Observable<ClientTask[]> {
        return loadPagedCollection((page, limit) => this.getPage(page, filter, limit));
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
