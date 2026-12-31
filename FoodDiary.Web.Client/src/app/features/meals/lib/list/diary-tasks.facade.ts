import { computed, DestroyRef, inject, Injectable, type Signal, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { catchError, map, type Observable, of } from 'rxjs';

import { normalizeMealType } from '../../../../shared/lib/meal-type.util';
import type { ClientTask } from '../../../../shared/models/dietologist.data';
import type { Meal } from '../../../../shared/models/meal.data';
import type { MealId } from '../../../../shared/models/semantics/entity-id';
import { DIARY_TASKS } from '../../../recommendations/contracts/diary-tasks';
import { MealService } from '../../api/meal.service';
import { MealTaskConfirmationService } from '../meal-task-confirmation.service';

@Injectable()
export class DiaryTasksFacade {
    private readonly api = inject(DIARY_TASKS, { optional: true });
    private readonly meals = inject(MealService);
    private readonly confirmations = this.api !== null ? inject(MealTaskConfirmationService) : null;
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly day = signal<Signal<string | undefined> | null>(null);
    private readonly revision = signal(0);
    private readonly result = rxResource({
        params: () => {
            const date = this.day()?.();
            return date !== undefined && this.api !== null ? { date, api: this.api, revision: this.revision() } : undefined;
        },
        stream: ({ params: { date, api } }) =>
            api.getDay(date).pipe(
                map(tasks => tasks.filter(task => activeOn(task, date))),
                catchError(() => {
                    this.failed();
                    return of([]);
                }),
            ),
        defaultValue: [],
    });
    public readonly tasks = this.result.value;
    public readonly refreshing = this.result.isLoading;
    public readonly linkedMeals = computed(
        () =>
            new Set(
                this.tasks().flatMap(task =>
                    task.status === 'Completed' && task.linkedMealId !== undefined && task.linkedMealId !== null ? [task.linkedMealId] : [],
                ),
            ),
    );

    public constructor() {
        this.confirmations?.changed$.pipe(takeUntilDestroyed()).subscribe(() => {
            this.refresh();
        });
    }

    private failed(): void {
        this.toast
            .error(this.translate.instant('MEAL_LIST.DIARY_TASKS.LOAD_ERROR'), {
                key: 'diary-tasks',
                action: this.translate.instant('ERRORS.RETRY'),
            })
            .onAction()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                this.refresh();
            });
    }

    public bind(day: Signal<string | undefined>): void {
        this.day.set(day);
    }

    public refresh(): void {
        // Keep the card in place during a refresh. A mutation during an in-flight read must supersede it.
        if (!this.result.reload() && this.result.isLoading()) {
            this.revision.update(value => value + 1);
        }
    }

    public link(task: ClientTask, meal: Meal): Observable<boolean> {
        return this.confirmations?.confirm(task, meal, true) ?? of(false);
    }

    public getLinkedMeal(id: MealId): Observable<Meal | null> {
        return this.meals.getById(id);
    }
}

function activeOn(task: ClientTask, date: string): boolean {
    return (
        task.canChangeStatus === true && task.status !== 'Cancelled' && task.mealDate === date && normalizeMealType(task.mealType) !== null
    );
}
