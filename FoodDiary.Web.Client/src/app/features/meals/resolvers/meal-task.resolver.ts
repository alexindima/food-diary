import { inject } from '@angular/core';
import type { ResolveFn } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { catchError, map, of, tap } from 'rxjs';

import { normalizeMealType } from '../../../shared/lib/meal-type.util';
import type { ClientTask } from '../../../shared/models/dietologist.data';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { DIARY_TASKS } from '../../recommendations/contracts/diary-tasks';
import { singleMealDiaryDay } from '../lib/list/meal-list-query';

export const mealTaskResolver: ResolveFn<ClientTask | null> = route => {
    const id = route.queryParamMap.get('taskId')?.trim();
    if (id === undefined || id.length === 0) {
        return null;
    }
    const tasks = inject(DIARY_TASKS);
    const toast = inject(FdUiToastService);
    const translate = inject(TranslateService);
    return tasks.getTask(entityId<'client-task'>(id)).pipe(
        map(task => {
            const date = task?.mealDate ?? undefined;
            return task?.id === id &&
                task.canChangeStatus === true &&
                task.status === 'Open' &&
                normalizeMealType(task.mealType) !== null &&
                singleMealDiaryDay(date, date) !== null
                ? task
                : null;
        }),
        catchError(() => of(null)),
        tap(task => {
            if (task === null) {
                toast.error(translate.instant('MEAL_TASK_CONFIRM.UNAVAILABLE'));
            }
        }),
    );
};
