import { computed, inject, Injectable, linkedSignal, type Signal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { forkJoin, map, of } from 'rxjs';

import { UserService } from '../../../shared/api/user.service';
import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import { BrowserStorageService } from '../../../shared/platform/browser-storage.service';
import { NutritionDataInvalidationService } from '../../../shared/state/nutrition-data-invalidation.service';
import { PLANNED_MEAL_ACTIONS } from '../../meals/contracts/planned-meal-actions';
import { MealPlanService } from '../api/meal-plan.service';
import { MealPlanDiaryFacade } from './meal-plan-diary.facade';
import { currentNumber, type MenuDay, menuDays, type MenuMeal, type MenuProduct, shiftDay } from './plan-calendar';

export type DiaryPlanItem = {
    key: string;
    source: MenuMeal | MenuProduct;
    name: string | null;
    quantity: number;
    unitKey: string;
    image: string | null;
    readonly: boolean;
};

function toItem(source: MenuMeal | MenuProduct): DiaryPlanItem {
    if ('recipeId' in source) {
        return {
            key: `meal:${source.id}`,
            source,
            name: source.recipeName ?? null,
            quantity: source.servings,
            unitKey: source.servingLabel,
            image: source.image,
            readonly: !Boolean(source.recipeServingRevision),
        };
    }
    return {
        key: `product:${source.id}`,
        source,
        name: source.name,
        quantity: source.amount,
        unitKey: source.unitKey,
        image: null,
        readonly:
            source.measurementRevision === undefined || !Number.isSafeInteger(source.measurementRevision) || source.measurementRevision < 0,
    };
}

const MEAL_ORDER = ['BREAKFAST', 'LUNCH', 'SNACK', 'DINNER', 'OTHER'];
function mealOrder(source: MenuMeal | MenuProduct): number {
    const index = MEAL_ORDER.indexOf(source.mealType.toUpperCase());
    return index === -1 ? MEAL_ORDER.length : index;
}

@Injectable()
export class DiaryPlanFacade {
    private readonly users = inject(UserService);
    private readonly plans = inject(MealPlanService);
    private readonly diary = inject(PLANNED_MEAL_ACTIONS, { optional: true }) === null ? null : inject(MealPlanDiaryFacade);
    private readonly storage = inject(BrowserStorageService);
    private readonly invalidation = inject(NutritionDataInvalidationService);
    private readonly language = injectCurrentLanguage();
    private readonly date = signal<Signal<string> | null>(null);
    private readonly userId = computed(() => this.users.user()?.id);
    private readonly active = rxResource({
        params: () => (this.diary === null ? undefined : this.userId()),
        stream: () => this.plans.getActive(),
    });
    private readonly selected = computed(() => {
        const plan = this.active.hasValue() ? this.active.value() : null;
        const date = this.date()?.();
        if (date === undefined || plan?.isActive !== true || typeof plan.startDate !== 'string') {
            return null;
        }
        const number = currentNumber(plan, date);
        // currentNumber clamps out-of-range dates for the plan page. The diary must match the date exactly.
        if (shiftDay(plan.startDate, number - 1) !== date) {
            return null;
        }
        const day = plan.days.find(candidate => candidate.dayNumber === number);
        return day === undefined ? null : { plan, day, date };
    });
    private readonly entries = rxResource({
        params: () => {
            const selected = this.selected();
            if (selected === null || this.diary === null) {
                return undefined;
            }
            return { ...selected, diary: this.diary, version: this.invalidation.mealsVersion() };
        },
        stream: ({ params: { diary, day, date } }) =>
            forkJoin({
                meals: day.meals.length > 0 ? diary.list(date) : of([]),
                products: (day.products?.length ?? 0) > 0 ? diary.listProducts(date) : of([]),
            }).pipe(map(({ meals, products }) => [...meals, ...products])),
    });
    public readonly error = computed(() => this.active.error() !== undefined || this.entries.error() !== undefined);
    public readonly loading = computed(() => this.active.isLoading() || this.entries.isLoading());
    private readonly day = linkedSignal({
        source: () => this.selected(),
        computation: (selected, previous): MenuDay | null => {
            if (selected === null || this.error()) {
                return null;
            }
            if (!this.entries.hasValue()) {
                return previous?.source === selected ? previous.value : null;
            }
            return (
                menuDays(selected.plan, selected.date, this.language(), this.entries.value()).find(day => day.date === selected.date) ??
                null
            );
        },
    });
    private readonly items = computed(() => {
        const day = this.day();
        return day === null
            ? []
            : [...day.meals, ...day.products]
                  .filter(item => item.entry === null)
                  .sort((left, right) => mealOrder(left) - mealOrder(right))
                  .map(toItem);
    });
    public readonly caption = computed(() => this.day()?.caption ?? '');
    public readonly initialLoading = computed(() => this.selected() !== null && this.day() === null && this.loading());
    public readonly scope = computed(() => {
        const selected = this.selected();
        const id = this.userId();
        if (selected === null || id === undefined) {
            return null;
        }
        const { plan, date } = selected;
        return `fd.diary.skipped.${id}.${plan.id}.${plan.scheduleRevision ?? plan.startDate}.${date}`;
    });
    private readonly skipped = linkedSignal(() => {
        const key = this.scope();
        const stored = key === null ? null : this.storage.getJson('local', key);
        return new Set<string>(Array.isArray(stored) ? stored.filter((value: unknown): value is string => typeof value === 'string') : []);
    });
    public readonly pending = computed(() => {
        const skipped = this.skipped();
        return this.items().filter(item => !skipped.has(item.key));
    });
    public readonly skippedCount = computed(() => this.items().length - this.pending().length);

    public bind(date: Signal<string>): void {
        this.date.set(date);
    }

    public skip(item: DiaryPlanItem): void {
        const key = this.scope();
        if (key === null || this.loading() || !this.pending().includes(item)) {
            return;
        }
        const skipped = new Set(this.skipped()).add(item.key);
        this.skipped.set(skipped);
        this.storage.setJson('local', key, [...skipped]);
    }

    public restore(): void {
        const key = this.scope();
        if (key !== null) {
            this.skipped.set(new Set());
            this.storage.removeItem('local', key);
        }
    }

    public retry(): void {
        if (this.entries.error() !== undefined) {
            this.entries.reload();
        } else {
            this.active.reload();
        }
    }

    public recorded(): void {
        this.invalidation.reportMealMutation();
    }
}
