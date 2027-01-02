import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    input,
    linkedSignal,
    output,
    signal,
    untracked,
} from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { applyEach, disabled, form, FormField, FormRoot, max, maxLength, min, pattern, required } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardSurfaceDirective,
    FdUiCheckboxComponent,
    FdUiInputComponent,
    FdUiSelectComponent,
    FdUiTextareaComponent,
} from 'fd-ui-kit';
import { finalize, tap } from 'rxjs';

import { adminId } from '../../../shared/models/semantics/admin-meaning';
import { adminMealPlanSaveFailureKey } from '../lib/admin-meal-plan-failure';
import { AdminMealPlansFacade } from '../lib/admin-meal-plans.facade';
import {
    CATALOG_DIETS,
    CATALOG_MEALS,
    type CatalogDay,
    type CatalogPlan,
    type CatalogPlanRequest,
    type CatalogRecipe,
} from '../models/admin-meal-plan.data';

const MAX_DAYS = 31;
const MAX_MEALS = 20;
const MAX_SERVINGS = 100;
const NAME_LENGTH = 256;
const DESCRIPTION_LENGTH = 2048;
type EditorModel = Omit<CatalogPlanRequest, 'description' | 'expectedRevision'> & { description: string };

function saveRequest(value: EditorModel, original: CatalogPlan | null): CatalogPlanRequest {
    const description = value.description.trim();
    return {
        ...value,
        description: description.length > 0 ? description : null,
        ...(original === null ? {} : { expectedRevision: original.revision }),
    };
}
const emptyModel = (): EditorModel => ({
    name: '',
    description: '',
    dietType: 'Balanced',
    durationDays: 1,
    targetCaloriesPerDay: null,
    isPublished: false,
    days: [{ dayNumber: 1, meals: [] }],
});

@Component({
    selector: 'fd-admin-meal-plan-editor',
    imports: [
        FdUiCardSurfaceDirective,
        FormField,
        FormRoot,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiInputComponent,
        FdUiSelectComponent,
        FdUiTextareaComponent,
        FdUiCheckboxComponent,
    ],
    templateUrl: './admin-meal-plan-editor.html',
    styleUrl: './admin-meal-plans.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminMealPlanEditorComponent {
    private readonly api = inject(AdminMealPlansFacade);
    private readonly destroyRef = inject(DestroyRef);
    private readonly translate = inject(TranslateService);

    public readonly plan = input<CatalogPlan | null>(null);
    public readonly saved = output();
    public readonly cancelled = output();
    private readonly recipeRequest = signal<{ search: string } | undefined>(undefined);
    private readonly recipeResource = rxResource({
        params: this.recipeRequest,
        stream: ({ params }) =>
            this.api.recipes(params.search).pipe(
                tap(recipes => {
                    if (this.recipeRequest() === params) {
                        this.applyRecipeSearch(recipes);
                    }
                }),
            ),
    });
    protected readonly saving = signal(false);
    private readonly saveErrorKey = signal<string | null>(null);
    private readonly recipeSearchErrorKey = linkedSignal({
        source: this.recipeResource.snapshot,
        computation: (snapshot, previous): string | null => {
            if (snapshot.status === 'error') {
                return 'ADMIN_MEAL_PLANS.RECIPE_ERROR';
            }
            return snapshot.status === 'loading' ? (previous?.value ?? null) : null;
        },
    });
    protected readonly error = computed(() => this.saveErrorKey() ?? this.recipeSearchErrorKey());
    protected readonly recipes = signal<CatalogRecipe[]>([]);
    protected readonly recipeSearch = signal('');
    protected readonly model = signal<EditorModel>(emptyModel());
    private readonly duration = computed(() => this.model().durationDays);
    protected readonly form = form(this.model, path => {
        disabled(path, { when: () => this.saving() });
        required(path.name);
        maxLength(path.name, NAME_LENGTH);
        pattern(path.name, /\S/);
        maxLength(path.description, DESCRIPTION_LENGTH);
        required(path.dietType);
        required(path.durationDays);
        min(path.durationDays, 1);
        max(path.durationDays, MAX_DAYS);
        min(path.targetCaloriesPerDay, 1);
        applyEach(path.days, day => {
            applyEach(day.meals, meal => {
                required(meal.mealType);
                required(meal.recipeId);
                required(meal.servings);
                min(meal.servings, 1);
                max(meal.servings, MAX_SERVINGS);
            });
        });
    });

    public constructor() {
        effect(() => {
            const plan = this.plan();
            untracked(() => {
                this.open(plan);
            });
        });
        effect(() => {
            const duration = this.duration();
            untracked(() => {
                this.resizeDays(duration);
            });
        });
    }

    private open(plan: CatalogPlan | null): void {
        this.saveErrorKey.set(null);
        this.recipeSearchErrorKey.set(null);
        if (plan === null) {
            this.model.set(emptyModel());
            this.recipes.set([]);
        } else {
            this.model.set({
                name: plan.name,
                description: plan.description ?? '',
                dietType: plan.dietType,
                durationDays: plan.durationDays,
                targetCaloriesPerDay: plan.targetCaloriesPerDay,
                isPublished: plan.isCurated,
                days: Array.from({ length: plan.durationDays }, (_, index) => ({
                    dayNumber: index + 1,
                    meals: (plan.days.find(day => day.dayNumber === index + 1)?.meals ?? []).map(meal => ({ ...meal })),
                })),
            });
            this.recipes.set(
                plan.days.flatMap(day =>
                    day.meals.map(meal => ({ id: meal.recipeId, name: meal.recipeName ?? meal.recipeId, servings: meal.servings })),
                ),
            );
        }
        this.searchRecipes();
    }

    private resizeDays(duration: number): void {
        if (!Number.isInteger(duration) || duration < 1 || duration > MAX_DAYS) {
            return;
        }
        this.model.update(model => ({
            ...model,
            days: Array.from({ length: duration }, (_, index) => model.days[index] ?? { dayNumber: index + 1, meals: [] }),
        }));
    }

    protected addMeal(dayIndex: number): void {
        this.updateMeals(dayIndex, day => ({
            ...day,
            meals:
                day.meals.length < MAX_MEALS
                    ? [...day.meals, { mealType: 'Breakfast', recipeId: adminId<'recipe'>(''), servings: 1 }]
                    : day.meals,
        }));
    }
    protected removeMeal(dayIndex: number, mealIndex: number): void {
        this.updateMeals(dayIndex, day => ({ ...day, meals: day.meals.filter((_, index) => index !== mealIndex) }));
    }
    private updateMeals(dayIndex: number, update: (day: CatalogDay) => CatalogDay): void {
        if (this.saving()) {
            return;
        }
        this.model.update(model => ({ ...model, days: model.days.map((day, index) => (index === dayIndex ? update(day) : day)) }));
    }
    protected readonly dietOptions = computed(() => {
        this.translate.currentLang();
        return CATALOG_DIETS.map(value => ({
            value,
            label: String(this.translate.instant(`ADMIN_MEAL_PLANS.DIET_TYPE.${value.toUpperCase()}`)),
        }));
    });
    protected readonly mealOptions = computed(() => {
        this.translate.currentLang();
        return CATALOG_MEALS.map(value => ({
            value,
            label: String(this.translate.instant(`ADMIN_MEAL_PLANS.MEAL_TYPE.${value.toUpperCase()}`)),
        }));
    });
    protected readonly recipeOptions = computed(() => {
        return this.recipes().map(recipe => ({ value: recipe.id, label: recipe.name }));
    });

    protected searchRecipes(): void {
        if (this.saving()) {
            return;
        }
        this.recipeRequest.set({ search: this.recipeSearch() });
    }

    private applyRecipeSearch(recipes: CatalogRecipe[]): void {
        const selected = new Set(this.model().days.flatMap(day => day.meals.map(meal => meal.recipeId)));
        this.recipes.update(current => [
            ...new Map([...current.filter(recipe => selected.has(recipe.id)), ...recipes].map(recipe => [recipe.id, recipe])).values(),
        ]);
    }
    protected cancel(): void {
        if (!this.saving()) {
            this.cancelled.emit();
        }
    }

    protected save(): void {
        this.saveErrorKey.set(null);
        if (this.form().invalid() || this.saving()) {
            this.saveErrorKey.set('ADMIN_MEAL_PLANS.INVALID');
            return;
        }
        const value = this.model();
        if (!Number.isInteger(value.durationDays) || value.days.some(day => day.meals.some(meal => !Number.isInteger(meal.servings)))) {
            this.saveErrorKey.set('ADMIN_MEAL_PLANS.INVALID');
            return;
        }
        if (value.isPublished && value.days.some(day => day.meals.length === 0)) {
            this.saveErrorKey.set('ADMIN_MEAL_PLANS.INCOMPLETE');
            return;
        }
        this.saving.set(true);
        const original = this.plan();
        this.api
            .save(original?.id ?? null, saveRequest(value, original))
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.saving.set(false);
                }),
            )
            .subscribe({
                next: () => {
                    this.saved.emit();
                },
                error: (error: unknown) => {
                    this.saveErrorKey.set(adminMealPlanSaveFailureKey(error));
                },
            });
    }
}
