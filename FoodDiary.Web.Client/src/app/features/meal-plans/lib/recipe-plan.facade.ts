import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, inject, Injectable, linkedSignal, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { isUncertainCreateFailure } from 'fd-api/replayable-create';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { catchError, EMPTY, expand, finalize, forkJoin, map, type Observable, of, reduce, switchMap, throwError } from 'rxjs';

import { UserService } from '../../../shared/api/user.service';
import { SessionEventsService } from '../../../shared/auth/session-events.service';
import { injectImagePreviews } from '../../../shared/lib/image-owner-preview';
import { recipePhotoSources, recipeUsesOwnerImagePreviews } from '../../../shared/lib/recipe-image.util';
import type { PageOf } from '../../../shared/models/page-of.data';
import type { MealPlanId, RecipeId } from '../../../shared/models/semantics/entity-id';
import { injectProfileCalendarDay } from '../../../shared/platform/profile-calendar-day';
import { NUTRITION_GOAL_LOOKUP } from '../../goals/contracts/nutrition-goal-lookup';
import { recipeIllustration } from '../../recipes/contracts/recipe-illustration';
import { RECIPE_LOOKUP } from '../../recipes/contracts/recipe-lookup';
import { MealPlanService, type PlanRecipeChange } from '../api/meal-plan.service';
import type { MealPlan, MealPlanSummary } from '../models/meal-plan.data';
import { planDayNumber, plannedServings } from '../models/meal-plan-values';
import type { PersonalPlanDraft } from '../models/personal-plan';
import { mealPlanErrorKey } from './meal-plan-errors';
import { currentNumber, todayKey } from './plan-calendar';
import { changesDay, planDays, plannedNutrition } from './recipe-plan-preview';

export type { RecipePlanDay } from './recipe-plan-preview';
export type RecipePlanData = { recipeId: RecipeId; planId?: MealPlanId; day?: number; servings?: number };
export type RecipePlanResult = { id: MealPlanId; day: number };
export const MAX_SERVINGS = 100;
export const NAME_LIMIT = 60;
const TOAST_DURATION = 6500;
const STATUS = 'MEAL_PLANS.RECIPE_STATUS.';
class PreviewChangedError extends Error {
    public override name = 'PreviewChangedError';
}

@Injectable()
export class RecipePlanFacade {
    private readonly data = inject<RecipePlanData>(FD_UI_DIALOG_DATA);
    private readonly dialog = inject<FdUiDialogRef<unknown, RecipePlanResult>>(FdUiDialogRef);
    private readonly api = inject(MealPlanService);
    private readonly recipes = inject(RECIPE_LOOKUP);
    private readonly goals = inject(NUTRITION_GOAL_LOOKUP);
    private readonly users = inject(UserService);
    private readonly session = inject(SessionEventsService);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly router = inject(Router);
    private readonly destroy = inject(DestroyRef);
    private readonly today = injectProfileCalendarDay(computed(() => this.users.user()?.timeZoneId));
    private readonly generation = signal(0);
    private readonly source = rxResource({
        params: this.generation,
        stream: () =>
            forkJoin({
                recipe: this.recipes.getById(this.data.recipeId),
                plans: this.personalPlans(),
                goals: this.goals().pipe(catchError(() => of(null))),
            }),
    });
    private readonly initial = computed(() => (this.source.hasValue() ? this.source.value() : null));
    private readonly item = computed(() => this.initial()?.recipe ?? null);
    private readonly cover = injectImagePreviews(
        computed(() => {
            const recipe = this.item();
            return recipe !== null ? recipePhotoSources(recipe, recipeUsesOwnerImagePreviews(recipe)).slice(0, 1) : [];
        }),
    );
    public readonly recipe = computed(() => {
        const recipe = this.item();
        return recipe !== null
            ? { name: recipe.name, illustration: recipeIllustration(recipe.category, recipe.id), imageUrl: this.cover.urls()[0] ?? null }
            : null;
    });
    public readonly plans = computed(() => this.initial()?.plans ?? []);
    private readonly choice = signal<MealPlanId | null | undefined>(this.data.planId);
    public readonly planId = computed(() => {
        const plans = this.plans();
        const choice = this.choice();
        if (choice !== undefined) {
            return choice;
        }
        return (plans.find(p => p.isActive === true) ?? plans[0])?.id ?? null;
    });
    private readonly detail = rxResource({
        params: () => {
            const id = this.planId();
            return id === null ? undefined : { id, generation: this.generation() };
        },
        stream: ({ params }) => this.api.getById(params.id),
    });
    private readonly plan = computed(() =>
        this.detail.hasValue() && this.detail.value().id === this.planId() ? this.detail.value() : null,
    );
    public readonly loading = computed(() => this.source.isLoading() || this.detail.isLoading());
    public readonly error = computed(() => {
        if (this.loading()) {
            return null;
        }
        if (this.source.error() !== undefined || this.detail.error() !== undefined) {
            return `${STATUS}LOAD_FAILED`;
        }
        if ((this.item()?.servingRevision ?? '').length === 0) {
            return `${STATUS}NO_RECIPE`;
        }
        return null;
    });
    public readonly saving = signal(false);
    public readonly name = signal<string>(this.translate.instant(`${STATUS}DEFAULT_NAME`));
    public readonly mealType = signal('Breakfast');
    public readonly servings = signal(this.data.servings ?? 1);
    private readonly selected = linkedSignal<number[]>(() => {
        const plan = this.plan();
        if (plan === null) {
            return [1];
        }
        const day = plan.id === this.data.planId ? this.data.day : undefined;
        return [day !== undefined && day > 0 && day <= plan.durationDays ? day : currentNumber(plan, todayKey(this.today()))];
    });
    private readonly replacements = signal<number[]>([]);
    public readonly nutrition = computed(() => plannedNutrition(this.item(), this.servings()));
    public readonly days = computed(() =>
        planDays({
            plan: this.plan(),
            goals: this.initial()?.goals ?? null,
            recipeId: this.data.recipeId,
            mealType: this.mealType(),
            calories: this.nutrition().calories,
            selected: this.selected(),
            replacements: this.replacements(),
        }),
    );
    private readonly targets = computed(() => this.days().filter(changesDay));
    public readonly readOnlyPlan = computed(() => this.planId() !== null && !this.loading() && (this.plan()?.revision ?? '').length === 0);
    public readonly canSave = computed(() => {
        if (this.loading() || this.saving() || this.error() !== null || this.targets().length === 0) {
            return false;
        }
        return this.planId() === null ? this.name().trim().length > 0 && this.name().length <= NAME_LIMIT : !this.readOnlyPlan();
    });
    private pending: { signature: string; request: Observable<MealPlan> } | null = null;

    public constructor() {
        this.session.sessionEnded$.pipe(takeUntilDestroyed()).subscribe(() => {
            this.dialog.close();
        });
    }

    private personalPlans(): Observable<MealPlanSummary[]> {
        const page = (n: number): Observable<PageOf<MealPlanSummary>> =>
            this.api.getPage(undefined, n, undefined, false).pipe(
                map(result => {
                    if (result.page !== n) {
                        throw new Error('Unexpected meal plan page');
                    }
                    return result;
                }),
            );
        return page(1).pipe(
            expand(response => (response.data.length > 0 && response.page < response.totalPages ? page(response.page + 1) : EMPTY)),
            reduce((all, response) => {
                for (const plan of response.data) {
                    if (!plan.isCurated) {
                        all.set(plan.id, plan);
                    }
                }
                return all;
            }, new Map<MealPlanId, MealPlanSummary>()),
            map(all => [...all.values()]),
        );
    }

    public selectPlan(id: string | null): void {
        if (this.saving()) {
            return;
        }
        const plan = this.plans().find(p => p.id === id);
        if (id !== null && plan === undefined) {
            return;
        }
        this.choice.set(plan?.id ?? null);
        this.replacements.set([]);
        this.selected.set([1]);
    }

    public toggleDay(number: number): void {
        this.toggleDays([number]);
    }
    public toggleDays(numbers: readonly number[]): void {
        if (this.saving()) {
            return;
        }
        const current = this.selected();
        const remove = numbers.every(n => current.includes(n));
        const keep = (n: number): boolean => (numbers.includes(n) ? !remove : current.includes(n));
        this.selected.set(
            this.days()
                .map(d => d.number)
                .filter(keep),
        );
        this.replacements.update(list => list.filter(keep));
    }

    public selectMeal(type: string): void {
        if (!this.saving() && type !== this.mealType()) {
            this.mealType.set(type);
            this.replacements.set([]);
        }
    }
    public setServings(number: number): void {
        if (!this.saving() && Number.isInteger(number)) {
            this.servings.set(Math.min(MAX_SERVINGS, Math.max(1, number)));
        }
    }
    public setReplace(day: number, replace: boolean): void {
        const entry = this.days().find(item => item.number === day);
        if (this.saving() || entry?.selected !== true || entry.occupied === null || entry.occupied.blocked) {
            return;
        }
        this.replacements.update(list => [...list.filter(n => n !== day), ...(replace ? [day] : [])]);
    }
    public retry(): void {
        this.replacements.set([]);
        if (this.planId() !== null) {
            this.choice.set(this.planId());
        }
        this.generation.update(n => n + 1);
    }
    public close(): void {
        if (!this.saving()) {
            this.dialog.close();
        }
    }

    public save(): void {
        const recipeRevision = this.item()?.servingRevision;
        const first = this.targets()[0];
        if (first === undefined || typeof recipeRevision !== 'string' || !this.canSave()) {
            return;
        }
        const plan = this.plan();
        const request = this.prepareRequest(plan, recipeRevision);
        this.saving.set(true);
        const unlock = this.dialog.acquireDismissalLock();
        request
            .pipe(
                takeUntilDestroyed(this.destroy),
                finalize(() => {
                    unlock();
                    this.saving.set(false);
                }),
            )
            .subscribe({
                next: saved => {
                    this.success(saved, first.number, plan === null);
                },
                error: (error: unknown) => {
                    this.failed(error);
                },
            });
    }

    private prepareRequest(plan: MealPlan | null, recipeRevision: string): Observable<MealPlan> {
        const change: PlanRecipeChange = {
            expectedRevision: plan?.revision ?? '',
            expectedRecipeRevision: recipeRevision,
            recipeId: this.data.recipeId,
            mealType: this.mealType(),
            days: this.targets().map(d => ({
                day: planDayNumber(d.number),
                servings: plannedServings(this.servings()),
                replace: d.replace,
            })),
        };
        const signature = JSON.stringify([plan?.id, this.name().trim(), change]);
        if (this.pending?.signature !== signature) {
            const key = crypto.randomUUID();
            const request = plan !== null ? this.api.addRecipe(plan.id, change, key) : this.create(change, key);
            this.pending = { signature, request };
        }
        return this.pending.request;
    }

    private create(change: PlanRecipeChange, key: string): Observable<MealPlan> {
        const draft: PersonalPlanDraft = {
            name: this.name().trim(),
            meals: change.days.map(item => ({
                day: item.day,
                servings: item.servings,
                mealType: change.mealType,
                recipeId: change.recipeId,
            })),
        };
        return this.api.previewPersonal(draft).pipe(
            switchMap(preview => {
                const slots = preview.plan.days.flatMap(day => day.meals);
                if (
                    slots.length !== draft.meals.length ||
                    slots.some(slot => slot.recipeId !== change.recipeId || slot.recipeServingRevision !== change.expectedRecipeRevision)
                ) {
                    return throwError(() => new PreviewChangedError());
                }
                const request = this.api.createPersonal(draft, preview.revision, key);
                // A lost create response must retry the identical reviewed payload and action key.
                if (this.pending !== null) {
                    this.pending.request = request;
                }
                return request;
            }),
        );
    }

    private failed(error: unknown): void {
        if (!isUncertainCreateFailure(error)) {
            this.pending = null;
            if (error instanceof PreviewChangedError || (error instanceof HttpErrorResponse && error.status === HTTP_STATUS.Conflict)) {
                this.toast.error(this.translate.instant(`${STATUS}CHANGED`));
                this.retry();
                return;
            }
        }
        this.toast.error(this.translate.instant(mealPlanErrorKey(error, `${STATUS}SAVE_FAILED`)));
    }
    private success(plan: MealPlan, day: number, created: boolean): void {
        const same = this.data.planId === plan.id;
        const toast = this.toast.success(this.translate.instant(STATUS + (created ? 'CREATED' : 'SAVED')), {
            detail: plan.name,
            duration: TOAST_DURATION,
            action: same ? undefined : this.translate.instant(`${STATUS}OPEN`),
        });
        const router = this.router;
        toast.onAction().subscribe(() => {
            void router.navigate(['/meal-plans', plan.id], { queryParams: { day } });
        });
        this.dialog.close({ id: plan.id, day });
    }
}
