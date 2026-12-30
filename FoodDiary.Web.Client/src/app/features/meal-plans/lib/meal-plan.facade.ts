import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HTTP_STATUS } from 'fd-api/http-status';
import { defer, finalize, type Observable, of, Subject, take, takeUntil } from 'rxjs';

import { SessionEventsService } from '../../../shared/auth/session-events.service';
import { normalizeMealType } from '../../../shared/lib/meal-type.util';
import type { MealPlanId } from '../../../shared/models/semantics/entity-id';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../shared/models/semantics/meal-quantity';
import { QuickMealService } from '../../meals/contracts/quick-meal';
import { PRODUCT_LOOKUP } from '../../products/contracts/product-lookup';
import { RECIPE_LOOKUP } from '../../recipes/contracts/recipe-lookup';
import { MealPlanService } from '../api/meal-plan.service';
import type { MealPlan, MealPlanMeal, MealPlanProduct } from '../models/meal-plan.data';
import { mealPlanErrorKey } from './meal-plan-errors';

@Injectable()
export class MealPlanFacade {
    private readonly destroyRef = inject(DestroyRef);
    private readonly service = inject(MealPlanService);
    private readonly recipeLookup = inject(RECIPE_LOOKUP);
    private readonly productLookup = inject(PRODUCT_LOOKUP);
    private readonly session = inject(SessionEventsService);
    private readonly quickMeal = inject(QuickMealService);
    public readonly hasMealDraft = this.quickMeal.hasItems;
    public readonly addingMealId = signal<MealPlanMeal['id'] | MealPlanProduct['id'] | null>(null);
    private readonly selectedPlanId = signal<MealPlanId | null>(null);
    private readonly selectionChanged = new Subject<void>();

    public readonly pendingAction = signal<'adopt' | 'delete' | null>(null);
    public readonly actionErrorKey = signal<string | null>(null);
    private readonly selectedPlanResource = rxResource({
        params: () => this.selectedPlanId(),
        stream: ({ params }): Observable<MealPlan | null> => {
            if (params === null || params.trim().length === 0) {
                return of(null);
            }

            return this.service.getById(params);
        },
    });

    private readonly loadedPlan = computed(() =>
        this.selectedPlanResource.hasValue() ? (this.selectedPlanResource.value() ?? null) : null,
    );
    // Starting a saved template uses its personal copy, which may predate later catalog edits.
    private readonly savedTemplate = computed(() => {
        const plan = this.loadedPlan();
        return plan?.isCurated === true && (plan.isActive === true || Boolean(plan.savedPlanId)) ? plan : null;
    });
    public readonly personalDestination = computed(() => {
        const template = this.savedTemplate();
        return template?.savedPlanId !== template?.id ? (template?.savedPlanId ?? null) : null;
    });
    public readonly selectedPlan = computed(() => (this.savedTemplate() === null ? this.loadedPlan() : null));
    public readonly isDetailLoading = computed(() => this.selectedPlanResource.isLoading() || this.personalDestination() !== null);
    public readonly hasDetailLoadError = computed(() => {
        const error = this.selectedPlanResource.error();
        return error !== undefined && !(error instanceof HttpErrorResponse && error.status === HTTP_STATUS.NotFound);
    });

    public loadPlan(id: MealPlanId | null): void {
        if (id !== this.selectedPlanId()) {
            this.selectionChanged.next();
            this.actionErrorKey.set(null);
        }
        this.selectedPlanId.set(id);
    }

    public retryPlan(): void {
        this.selectedPlanResource.reload();
    }

    public addMealToDiary(meal: MealPlanMeal, date: string): void {
        this.prepareDraft(
            meal.id,
            () => this.recipeLookup.getById(meal.recipeId),
            'MEAL_PLANS.ERROR_ADD_MEAL',
            recipe => {
                const revision = meal.recipeServingRevision;
                if (recipe.id !== meal.recipeId || (Boolean(revision) && revision !== recipe.servingRevision)) {
                    this.actionErrorKey.set('NUTRITION_COMPLETENESS.DRAFT_SOURCE_CHANGED');
                    return;
                }
                // Older plans used zero for an unspecified portion. Keep explicit draft quantities subject to validation.
                const servings = meal.servings === 0 ? 1 : meal.servings;
                if (this.quickMeal.addRecipe(recipe, servings)) {
                    this.setDraftDetails(meal, date);
                }
            },
        );
    }

    public addProductToDiary(item: MealPlanProduct, date: string): void {
        this.prepareDraft(
            item.id,
            () => this.productLookup(item.productId),
            'MEAL_PLANS.UI.RECIPE_UNAVAILABLE',
            product => {
                if (item.measurementRevision !== undefined && item.measurementRevision !== product.measurementRevision) {
                    this.actionErrorKey.set('NUTRITION_COMPLETENESS.DRAFT_SOURCE_CHANGED');
                    return;
                }
                if (
                    product.id !== item.productId ||
                    product.baseUnit !== item.unit ||
                    !Number.isFinite(item.amount) ||
                    item.amount <= 0 ||
                    item.amount > MAXIMUM_CONSUMED_QUANTITY
                ) {
                    this.actionErrorKey.set('NUTRITION_COMPLETENESS.PRODUCT_CHANGED');
                    return;
                }
                if (this.quickMeal.addProduct(product, item.amount)) {
                    this.setDraftDetails(item, date);
                }
            },
        );
    }

    private setDraftDetails(item: MealPlanMeal | MealPlanProduct, date: string): void {
        this.quickMeal.updateDetails({
            mealType: normalizeMealType(item.mealType) ?? 'OTHER',
            ...(date.length > 0 ? { date } : {}),
        });
    }

    private prepareDraft<T extends object>(
        id: MealPlanMeal['id'] | MealPlanProduct['id'],
        lookup: () => Observable<T | null>,
        unavailable: string,
        add: (item: T) => void,
    ): void {
        if (this.addingMealId() !== null || this.hasMealDraft()) {
            return;
        }
        this.addingMealId.set(id);
        this.actionErrorKey.set(null);
        defer(lookup)
            .pipe(
                take(1),
                takeUntil(this.selectionChanged),
                takeUntil(this.session.sessionEnded$),
                takeUntil(this.session.authenticated$),
                takeUntil(this.session.localSessionInvalidating$),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.addingMealId.set(null);
                }),
            )
            .subscribe({
                next: item => {
                    if (item === null || this.hasMealDraft()) {
                        this.actionErrorKey.set(item === null ? unavailable : 'MEAL_PLANS.FINISH_DRAFT');
                        return;
                    }
                    add(item);
                },
                error: () => {
                    this.actionErrorKey.set(unavailable);
                },
            });
    }

    public adopt(id: MealPlanId, onSuccess: () => void): void {
        if (this.pendingAction() !== null) {
            return;
        }
        this.pendingAction.set('adopt');
        this.actionErrorKey.set(null);
        this.service
            .adopt(id)
            .pipe(
                takeUntil(this.selectionChanged),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.pendingAction.set(null);
                }),
            )
            .subscribe({
                next: () => {
                    onSuccess();
                },
                error: (error: unknown) => {
                    this.actionErrorKey.set(mealPlanErrorKey(error, 'MEAL_PLANS.ERROR_ADOPT'));
                },
            });
    }

    public deletePlan(id: MealPlanId, onSuccess: () => void): void {
        const plan = this.selectedPlan();
        if (plan?.id !== id || plan.isCurated || plan.isActive === true || this.pendingAction() !== null) {
            return;
        }
        this.pendingAction.set('delete');
        this.actionErrorKey.set(null);
        this.service
            .deletePlan(id, 'none')
            .pipe(
                takeUntil(this.selectionChanged),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.pendingAction.set(null);
                }),
            )
            .subscribe({
                next: () => {
                    this.selectedPlanId.set(null);
                    onSuccess();
                },
                error: (error: unknown) => {
                    if (error instanceof HttpErrorResponse && error.status === HTTP_STATUS.Conflict) {
                        this.actionErrorKey.set('MEAL_PLANS.UI.SCHEDULE_CONFLICT');
                        this.retryPlan();
                        return;
                    }
                    this.actionErrorKey.set('MEAL_PLANS.ERROR_DELETE');
                },
            });
    }
}
