import { inject, Service } from '@angular/core';
import { map, type Observable, of } from 'rxjs';

import type { MealPlanId, ShoppingListId } from '../../../shared/models/semantics/entity-id';
import { type MealPlanRange, MealPlanService, type PlannedIngredient } from '../api/meal-plan.service';
import type { MealPlan } from '../models/meal-plan.data';
export type { MealPlanRange } from '../api/meal-plan.service';
@Service()
export class PlanWorkflowService {
    private readonly api = inject(MealPlanService);
    public scheduleFor(plan: MealPlan): Observable<{ revision: string; replacing: string | null } | null> {
        // Edits must use the version displayed on the page, even if another tab changed it.
        const current = plan.isActive === true ? of(plan) : this.api.getActive();
        return current.pipe(
            map(active => {
                if (active === null) {
                    return { revision: 'none', replacing: null };
                }
                // Another tab started this plan since the preview loaded. Never authorize a date change from a start prompt.
                if (
                    plan.isActive !== true &&
                    (active.id === plan.id || active.id === plan.savedPlanId || active.sourcePlanId === plan.id)
                ) {
                    return null;
                }
                if (typeof active.scheduleRevision !== 'string' || active.scheduleRevision.trim().length === 0) {
                    throw new Error('Missing active schedule revision');
                }
                return { revision: active.scheduleRevision, replacing: active.id === plan.id ? null : active.name };
            }),
        );
    }
    public start(id: MealPlanId, date: string, revision: string): Observable<MealPlanId> {
        return this.api.start(id, date, revision).pipe(map(plan => plan.id));
    }
    public finish(id: MealPlanId, revision: string): Observable<null> {
        return this.api.finish(id, revision).pipe(map(() => null));
    }
    public previewShoppingList(id: MealPlanId, range: MealPlanRange): Observable<PlannedIngredient[]> {
        return this.api.previewShoppingList(id, range).pipe(map(items => items.map(item => ({ ...item, unit: item.unit?.toUpperCase() }))));
    }
    public generateShoppingList(id: MealPlanId, range: MealPlanRange): Observable<ShoppingListId> {
        return this.api.generateShoppingList(id, range).pipe(map(list => list.id));
    }
}
