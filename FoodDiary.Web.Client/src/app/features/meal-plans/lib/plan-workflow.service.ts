import { inject, Service } from '@angular/core';
import { map, type Observable } from 'rxjs';

import type { MealPlanId, ShoppingListId } from '../../../shared/models/semantics/entity-id';
import { type MealPlanRange, MealPlanService, type PlannedIngredient } from '../api/meal-plan.service';
export type { MealPlanRange } from '../api/meal-plan.service';
@Service()
export class PlanWorkflowService {
    private readonly api = inject(MealPlanService);
    public start(id: MealPlanId, date: string): Observable<MealPlanId> {
        return this.api.start(id, date).pipe(map(plan => plan.id));
    }
    public finish(id: MealPlanId): Observable<null> {
        return this.api.finish(id).pipe(map(() => null));
    }
    public previewShoppingList(id: MealPlanId, range: MealPlanRange): Observable<PlannedIngredient[]> {
        return this.api.previewShoppingList(id, range).pipe(map(items => items.map(item => ({ ...item, unit: item.unit?.toUpperCase() }))));
    }
    public generateShoppingList(id: MealPlanId, range: MealPlanRange): Observable<ShoppingListId> {
        return this.api.generateShoppingList(id, range).pipe(map(list => list.id));
    }
}
