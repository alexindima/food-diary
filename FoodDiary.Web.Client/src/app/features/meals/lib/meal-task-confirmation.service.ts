import { inject, Service } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { catchError, defer, finalize, map, type Observable, of, Subject, switchMap, take, tap } from 'rxjs';

import type { ClientTask } from '../../../shared/models/dietologist.data';
import type { Meal } from '../../../shared/models/meal.data';
import { DIARY_TASKS } from '../../recommendations/contracts/diary-tasks';
import { MealTaskConfirmationComponent, type MealTaskConfirmationData } from '../dialogs/meal-task-confirmation/meal-task-confirmation';
import { injectMealProfileZone } from './meal-date-input.utils';
import { canLinkMealTask } from './meal-task';

const UNDO_MS = 10_000;

// Both entry points use the same explicit confirmation. Undo may outlive the editor.
@Service()
export class MealTaskConfirmationService {
    private readonly tasks = inject(DIARY_TASKS);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly zone = injectMealProfileZone();
    private readonly changed = new Subject<void>();
    private pending = false;

    public readonly changed$ = this.changed.asObservable();

    public confirm(task: ClientTask, meal: Meal, existing: boolean): Observable<boolean> {
        return defer(() => {
            const zone = this.zone();
            if (this.pending || !canLinkMealTask(task, meal, zone)) {
                return of(false);
            }
            const ref = this.dialogs.open<MealTaskConfirmationComponent, MealTaskConfirmationData, boolean>(MealTaskConfirmationComponent, {
                size: 'sm',
                preset: 'confirm',
                ariaLabel: this.translate.instant('MEAL_TASK_CONFIRM.TITLE'),
                data: { task, meal, existing, zone },
            });
            this.pending = true;
            return ref.afterClosed().pipe(
                take(1),
                switchMap(confirmed =>
                    confirmed === true
                        ? this.tasks.complete(task.id, meal.id, task.statusChangedAtUtc).pipe(
                              tap(completed => {
                                  this.changed.next();
                                  this.offerUndo(completed);
                              }),
                              map(() => true),
                          )
                        : of(false),
                ),
                finalize(() => {
                    this.pending = false;
                    ref.close();
                }),
            );
        }).pipe(
            catchError(() => {
                this.changed.next();
                this.toast.error(this.translate.instant('MEAL_TASK_CONFIRM.FAILED'));
                return of(false);
            }),
        );
    }

    private offerUndo(completed: ClientTask): void {
        const message = this.translate.instant('MEAL_TASK_CONFIRM.DONE');
        if (completed.statusChangedAtUtc === null) {
            this.toast.success(message);
            return;
        }
        const ref = this.toast.success(message, {
            action: this.translate.instant('MEAL_TASK_CONFIRM.UNDO'),
            duration: UNDO_MS,
            key: crypto.randomUUID(),
        });
        ref.onAction()
            .pipe(
                take(1),
                switchMap(() => this.tasks.reopen(completed.id, completed.statusChangedAtUtc)),
                finalize(() => {
                    this.changed.next();
                }),
            )
            .subscribe({
                next: () => this.toast.success(this.translate.instant('MEAL_TASK_CONFIRM.UNDONE')),
                error: () => this.toast.error(this.translate.instant('MEAL_TASK_CONFIRM.UNDO_FAILED')),
            });
    }
}
