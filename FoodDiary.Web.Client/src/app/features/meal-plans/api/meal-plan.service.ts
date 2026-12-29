import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { replayableCreate } from 'fd-api/replayable-create';
import { catchError, map, type Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { MealPlansSdk } from '../../../shared/api/sdk/generated/api/meal-plans.service';
import { createSdkConnection } from '../../../shared/api/sdk/sdk-connection';
import { sdkQueryString } from '../../../shared/api/sdk/sdk-query';
import { requireSdkFields, sdkPage } from '../../../shared/api/sdk/sdk-response';
import { shoppingListFromSdk } from '../../../shared/api/sdk/shopping-sdk.mapper';
import { rethrowApiError } from '../../../shared/lib/api-error.utils';
import type { PageOf } from '../../../shared/models/page-of.data';
import type { MealPlanId, RecipeId } from '../../../shared/models/semantics/entity-id';
import type { ShoppingList } from '../../../shared/models/shopping-list.data';
import type { MealPlan, MealPlanSummary } from '../models/meal-plan.data';
import type { PlanDayNumber, PlannedServings } from '../models/meal-plan-values';
import type { PersonalPlanDraft, PersonalPlanPreview } from '../models/personal-plan';
import { mealPlanFromSdk, mealPlanSummaryFromSdk } from './meal-plan-sdk.mapper';

export type MealPlanRange = { fromDay: number; dayCount: number };
export type PlanRecipeChange = {
    expectedRevision: string;
    recipeId: RecipeId;
    expectedRecipeRevision: string;
    mealType: string;
    days: Array<{ day: PlanDayNumber; servings: PlannedServings; replace: boolean }>;
};
export type PlannedIngredient = { name: string; amount?: number | null; unit?: string | null; note?: string | null };

const DEFAULT_PAGE_SIZE = 50;

@Service()
export class MealPlanService {
    private readonly http = inject(HttpClient);

    protected readonly baseUrl = environment.apiUrls.mealPlans;
    private readonly sdk = createSdkConnection(MealPlansSdk, this.baseUrl, this.http);

    public previewPersonal(draft: PersonalPlanDraft): Observable<PersonalPlanPreview> {
        return this.sdk.client.postMealPlansPreview({ version: this.sdk.version, createPersonalMealPlanHttpRequest: draft }).pipe(
            map(response => {
                const value = requireSdkFields(response, ['plan', 'ingredients']);
                const plan = requireSdkFields(value.plan, ['revision']);
                return {
                    plan: mealPlanFromSdk(plan),
                    revision: plan.revision,
                    ingredients: value.ingredients.map(item => requireSdkFields(item, ['name'])),
                };
            }),
            catchError((error: unknown) => rethrowApiError('Preview personal meal plan error', error)),
        );
    }

    public createPersonal(draft: PersonalPlanDraft, expectedRevision: string, key: string): Observable<MealPlan> {
        return replayableCreate(
            idempotencyKey =>
                this.sdk.client.postMealPlans({
                    version: this.sdk.version,
                    idempotencyKey,
                    createPersonalMealPlanHttpRequest: { ...draft, expectedRevision },
                }),
            key,
        ).pipe(
            map(mealPlanFromSdk),
            catchError((error: unknown) => rethrowApiError('Create personal meal plan error', error)),
        );
    }

    public getPage(dietType?: string, page = 1, limit = DEFAULT_PAGE_SIZE, isCurated?: boolean): Observable<PageOf<MealPlanSummary>> {
        return this.sdk.client.getMealPlans({ version: this.sdk.version, page, limit, dietType: sdkQueryString(dietType), isCurated }).pipe(
            map(value => sdkPage(value, mealPlanSummaryFromSdk)),
            catchError((error: unknown) => rethrowApiError('Get meal plans error', error)),
        );
    }

    public getById(id: MealPlanId): Observable<MealPlan> {
        return this.sdk.client.getMealPlansById({ version: this.sdk.version, id }).pipe(
            map(mealPlanFromSdk),
            catchError((error: unknown) => rethrowApiError('Get meal plan error', error)),
        );
    }

    public addRecipe(id: MealPlanId, change: PlanRecipeChange, key: string): Observable<MealPlan> {
        return replayableCreate(
            idempotencyKey =>
                this.sdk.client.postMealPlansByIdMeals({
                    version: this.sdk.version,
                    id,
                    idempotencyKey,
                    addMealPlanRecipeHttpRequest: change,
                }),
            key,
        ).pipe(
            map(mealPlanFromSdk),
            catchError((error: unknown) => rethrowApiError('Add recipe to meal plan error', error)),
        );
    }

    public adopt(id: MealPlanId): Observable<MealPlan> {
        return replayableCreate(idempotencyKey =>
            this.sdk.client.postMealPlansByIdAdopt({ version: this.sdk.version, id, idempotencyKey }),
        ).pipe(
            map(mealPlanFromSdk),
            catchError((error: unknown) => rethrowApiError('Adopt meal plan error', error)),
        );
    }

    public deletePlan(id: MealPlanId, expectedScheduleRevision: string): Observable<void> {
        return this.sdk.client
            .deleteMealPlansById({ version: this.sdk.version, id, expectedScheduleRevision })
            .pipe(catchError((error: unknown) => rethrowApiError('Delete meal plan error', error)));
    }

    public getActive(): Observable<MealPlan | null> {
        return this.sdk.client
            .getMealPlansActive({ version: this.sdk.version }, 'response')
            .pipe(map(response => (response.body === null ? null : mealPlanFromSdk(response.body))));
    }

    public start(id: MealPlanId, startDate: string, expectedScheduleRevision: string): Observable<MealPlan> {
        return this.sdk.client
            .postMealPlansByIdStart({ version: this.sdk.version, id, startMealPlanHttpRequest: { startDate, expectedScheduleRevision } })
            .pipe(map(mealPlanFromSdk));
    }

    public finish(id: MealPlanId, expectedScheduleRevision: string): Observable<void> {
        return this.sdk.client.postMealPlansByIdFinish({
            version: this.sdk.version,
            id,
            finishMealPlanHttpRequest: { expectedScheduleRevision },
        });
    }

    public previewShoppingList(id: MealPlanId, range: MealPlanRange): Observable<PlannedIngredient[]> {
        return this.sdk.client
            .getMealPlansByIdShoppingList({ version: this.sdk.version, id, ...range })
            .pipe(map(items => items.map(item => requireSdkFields(item, ['name']))));
    }

    public generateShoppingList(id: MealPlanId, range: MealPlanRange): Observable<ShoppingList> {
        return replayableCreate(idempotencyKey =>
            this.sdk.client.postMealPlansByIdShoppingList({ version: this.sdk.version, id, idempotencyKey, ...range }),
        ).pipe(
            map(shoppingListFromSdk),
            catchError((error: unknown) => rethrowApiError('Generate shopping list error', error)),
        );
    }
}
