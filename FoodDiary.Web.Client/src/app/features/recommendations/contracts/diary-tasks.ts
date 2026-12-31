import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

import type { ClientTask } from '../../../shared/models/dietologist.data';
import type { UtcInstant } from '../../../shared/models/semantics/date-value';
import type { ClientTaskId, MealId } from '../../../shared/models/semantics/entity-id';

export type DiaryTasks = {
    readonly changed$: Observable<ClientTask>;
    getDay: (date: string) => Observable<ClientTask[]>;
    getTask: (id: ClientTaskId) => Observable<ClientTask | null>;
    complete: (id: ClientTaskId, mealId: MealId, changedAt: UtcInstant | null) => Observable<ClientTask>;
    reopen: (id: ClientTaskId, changedAt: UtcInstant | null) => Observable<ClientTask>;
};

export const DIARY_TASKS = new InjectionToken<DiaryTasks>('DIARY_TASKS');
