import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { finalize, map, type Observable } from 'rxjs';

import type { MealPlanId } from '../../../../shared/models/semantics/entity-id';
import { MealPlanService } from '../../api/meal-plan.service';
import type { MealPlanSummary } from '../../models/meal-plan.data';
import { mealPlanErrorKey } from '../meal-plan-errors';
import { MealPlanListFacade } from './meal-plan-list.facade';

export function savedPlanId(plan: MealPlanSummary): MealPlanId | null {
    return plan.isCurated ? (plan.savedPlanId ?? null) : plan.id;
}

@Injectable()
export class MealPlanBookmarksFacade {
    private readonly service = inject(MealPlanService);
    private readonly list = inject(MealPlanListFacade);
    private readonly translate = inject(TranslateService);
    private readonly toast = inject(FdUiToastService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly countVersion = signal(0);
    private readonly count = rxResource({
        params: this.countVersion,
        stream: () => this.service.getPage(undefined, 1, 1, false).pipe(map(page => page.totalItems)),
    });
    public readonly savedCount = computed(() => (this.count.hasValue() ? this.count.value() : null));
    public readonly pendingId = signal<MealPlanId | null>(null);

    public save(plan: MealPlanSummary): void {
        if (savedPlanId(plan) === null && this.canChange(plan)) {
            this.submit(plan.id, this.service.adopt(plan.id), 'save');
        }
    }

    public remove(plan: MealPlanSummary, onRemoved: (id: MealPlanId) => void): void {
        const id = savedPlanId(plan);
        if (id !== null && this.canChange(plan)) {
            const revision = plan.isActive === true ? plan.scheduleRevision : 'none';
            if (typeof revision !== 'string' || revision.trim().length === 0) {
                this.refreshAfterConflict();
                return;
            }
            this.submit(plan.id, this.service.deletePlan(id, revision), 'remove', () => {
                onRemoved(id);
            });
        }
    }

    private refreshAfterConflict(): void {
        this.toast.error(this.translate.instant('MEAL_PLANS.UI.SCHEDULE_CONFLICT'));
        this.list.retryPlans();
        this.countVersion.update(version => version + 1);
    }

    private canChange(plan: MealPlanSummary): boolean {
        return (
            this.pendingId() === null &&
            !this.list.isLoading() &&
            this.list.plans().some(current => current.id === plan.id && savedPlanId(current) === savedPlanId(plan))
        );
    }

    private submit(id: MealPlanId, request: Observable<unknown>, action: 'save' | 'remove', onSuccess?: () => void): void {
        this.pendingId.set(id);
        request
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.pendingId.set(null);
                }),
            )
            .subscribe({
                next: () => {
                    onSuccess?.();
                    this.list.retryPlans();
                    this.countVersion.update(version => version + 1);
                    this.toast.success(
                        this.translate.instant(action === 'save' ? 'MEAL_PLANS.CATALOG_UI.SAVED' : 'MEAL_PLANS.CATALOG_UI.REMOVED'),
                    );
                },
                error: (error: unknown) => {
                    if (action === 'remove' && error instanceof HttpErrorResponse && error.status === HTTP_STATUS.Conflict) {
                        this.refreshAfterConflict();
                        return;
                    }
                    const key = action === 'save' ? 'MEAL_PLANS.ERROR_ADOPT' : 'MEAL_PLANS.ERROR_DELETE';
                    this.toast.error(this.translate.instant(mealPlanErrorKey(error, key)));
                },
            });
    }
}
