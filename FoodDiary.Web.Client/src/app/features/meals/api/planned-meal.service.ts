import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { map, type Observable } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { MealsSdk } from '../../../shared/api/sdk/generated/api/meals.service';
import type { PlannedMealHttpResponse } from '../../../shared/api/sdk/generated/model/planned-meal-http-response';
import type { PlannedProductHttpResponse } from '../../../shared/api/sdk/generated/model/planned-product-http-response';
import { createSdkConnection } from '../../../shared/api/sdk/sdk-connection';
import { requireSdkFields, sdkEnum } from '../../../shared/api/sdk/sdk-response';
import { MeasurementUnit } from '../../../shared/models/product.data';
import { type CalendarDate, calendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type {
    PlannedMealActions,
    PlannedMealEntry,
    PlannedMealInput,
    PlannedProductEntry,
    PlannedProductInput,
} from '../contracts/planned-meal-actions';

function plannedMealFromSdk(response: PlannedMealHttpResponse): PlannedMealEntry {
    const value = requireSdkFields(response, ['mealId', 'planMealId', 'recipeId', 'date', 'servings', 'revision']);
    return {
        mealId: entityId<'meal'>(value.mealId),
        canRemoveFromPlan: value.canRemoveFromPlan === true,
        planMealId: entityId<'meal-plan-meal'>(value.planMealId),
        recipeId: entityId<'recipe'>(value.recipeId),
        date: calendarDate(value.date),
        servings: value.servings,
        revision: value.revision,
        caloriesPerServing: value.caloriesPerServing ?? null,
        proteinsPerServing: value.proteinsPerServing ?? null,
        fatsPerServing: value.fatsPerServing ?? null,
        carbsPerServing: value.carbsPerServing ?? null,
    };
}

function plannedProductFromSdk(response: PlannedProductHttpResponse): PlannedProductEntry {
    const value = requireSdkFields(response, ['mealId', 'planProductId', 'productId', 'date', 'amount', 'unit', 'revision', 'baseAmount']);
    return {
        mealId: entityId<'meal'>(value.mealId),
        canRemoveFromPlan: value.canRemoveFromPlan === true,
        planProductId: entityId<'meal-plan-product'>(value.planProductId),
        productId: entityId<'product'>(value.productId),
        date: calendarDate(value.date),
        amount: value.amount,
        unit: sdkEnum(value.unit.toUpperCase(), Object.values(MeasurementUnit)),
        revision: value.revision,
        baseAmount: value.baseAmount,
        caloriesPerBase: value.caloriesPerBase ?? null,
        proteinsPerBase: value.proteinsPerBase ?? null,
        fatsPerBase: value.fatsPerBase ?? null,
        carbsPerBase: value.carbsPerBase ?? null,
    };
}

@Service()
export class PlannedMealService implements PlannedMealActions {
    private readonly http = inject(HttpClient);
    private readonly sdk = createSdkConnection(MealsSdk, environment.apiUrls.meals, this.http);

    public list(date: CalendarDate, toDate?: CalendarDate): Observable<PlannedMealEntry[]> {
        return this.sdk.client.getMealsPlanned({ version: this.sdk.version, date, toDate }).pipe(map(rows => rows.map(plannedMealFromSdk)));
    }

    public create(input: PlannedMealInput): Observable<PlannedMealEntry> {
        return this.sdk.client
            .postMealsPlanned({ version: this.sdk.version, createPlannedMealHttpRequest: input })
            .pipe(map(plannedMealFromSdk));
    }

    public update(entry: PlannedMealEntry, servings: number): Observable<PlannedMealEntry> {
        return this.sdk.client
            .patchMealsPlannedById({
                version: this.sdk.version,
                id: entry.mealId,
                expectedRevision: entry.revision,
                updatePlannedMealHttpRequest: { servings },
            })
            .pipe(map(plannedMealFromSdk));
    }

    public listProducts(date: CalendarDate, toDate?: CalendarDate): Observable<PlannedProductEntry[]> {
        return this.sdk.client
            .getMealsPlannedProducts({ version: this.sdk.version, date, toDate })
            .pipe(map(rows => rows.map(plannedProductFromSdk)));
    }

    public createProduct(input: PlannedProductInput): Observable<PlannedProductEntry> {
        return this.sdk.client
            .postMealsPlannedProducts({ version: this.sdk.version, createPlannedProductHttpRequest: input })
            .pipe(map(plannedProductFromSdk));
    }

    public updateProduct(entry: PlannedProductEntry, amount: number): Observable<PlannedProductEntry> {
        return this.sdk.client
            .patchMealsPlannedProductsById({
                version: this.sdk.version,
                id: entry.mealId,
                expectedRevision: entry.revision,
                updatePlannedProductHttpRequest: { amount },
            })
            .pipe(map(plannedProductFromSdk));
    }

    public remove(entry: PlannedMealEntry | PlannedProductEntry): Observable<void> {
        return this.sdk.client.deleteMealsPlannedById({ version: this.sdk.version, id: entry.mealId, expectedRevision: entry.revision });
    }
}
