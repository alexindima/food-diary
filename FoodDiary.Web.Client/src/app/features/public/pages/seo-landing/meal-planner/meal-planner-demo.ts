import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCheckboxComponent } from 'fd-ui-kit/checkbox/fd-ui-checkbox';

import { resolveRussianPluralCategory } from '../../../../../shared/i18n/russian-plural.utils';

const dishes = {
    BOWL: { photo: 'products/salmon-bowl', grams: { SALMON: 120, QUINOA: 60, AVOCADO: 50, CUCUMBER: 80, TOMATO: 70 } },
    SOUP: { photo: 'meals/lunch-soup', grams: { CHICKEN: 100, POTATO: 120, CARROT: 50, HERBS: 10 } },
    SALAD: { photo: 'products/chicken-avocado-salad', grams: { CHICKEN: 100, AVOCADO: 50, CUCUMBER: 60, TOMATO: 70, HERBS: 20 } },
    YOGURT: { photo: 'products/granola', grams: { YOGURT: 200, GRANOLA: 45 } },
} as const;

type Dish = keyof typeof dishes;
type Dinner = { day: string; dish: Dish };
type Grocery = { name: string; grams: number; checked: boolean; parts: readonly number[] };

@Component({
    selector: 'fd-meal-planner-demo',
    imports: [NgOptimizedImage, TranslatePipe, FdUiButtonComponent, FdUiCheckboxComponent],
    templateUrl: './meal-planner-demo.html',
    styleUrl: './meal-planner-demo.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealPlannerDemoComponent {
    private readonly dinners = signal<readonly Dinner[]>([
        { day: 'MONDAY', dish: 'BOWL' },
        { day: 'WEDNESDAY', dish: 'SOUP' },
        { day: 'FRIDAY', dish: 'SALAD' },
    ]);
    private spare: Dish = 'YOGURT';
    protected readonly maxServings = 8;
    protected readonly servings = signal(2);
    protected readonly servingKey = computed(
        () => `MEAL_PLANNER_PAGE.DEMO.SERVINGS.${resolveRussianPluralCategory(this.servings()).toUpperCase()}`,
    );
    public readonly startWithShopping = input(false);
    protected readonly shopping = linkedSignal(() => this.startWithShopping());
    protected readonly meals = computed(() =>
        this.dinners().map(({ day, dish }) => ({
            day,
            dish,
            image: `assets/images/stubs/${dishes[dish].photo}-photo.webp`,
        })),
    );
    private readonly totals = computed(() => {
        const totals = new Map<string, number[]>();
        for (const { dish } of this.dinners()) {
            for (const [name, amount] of Object.entries(dishes[dish].grams)) {
                totals.set(name, [...(totals.get(name) ?? []), amount * this.servings()]);
            }
        }
        return totals;
    });

    // Keep ticks when switching views, but recheck items after their quantity changes.
    protected readonly groceries = linkedSignal<Map<string, number[]>, readonly Grocery[]>({
        source: this.totals,
        computation: (totals, previous) =>
            Array.from(totals, ([name, parts]) => {
                const grams = parts.reduce((sum, value) => sum + value, 0);
                return {
                    name,
                    parts,
                    grams,
                    checked: previous?.value.some(item => item.name === name && item.grams === grams && item.checked) ?? false,
                };
            }).sort((a, b) => (a.parts.length === b.parts.length ? b.grams - a.grams : b.parts.length - a.parts.length)),
    });
    protected readonly remaining = computed(() => this.groceries().filter(item => !item.checked).length);

    protected changeServings(delta: number): void {
        this.servings.update(count => Math.max(1, Math.min(this.maxServings, count + delta)));
    }

    protected swap(day: string, dish: Dish): void {
        this.dinners.update(meals => meals.map(meal => (meal.day === day ? { day, dish: this.spare } : meal)));
        this.spare = dish;
    }

    protected check(name: string, checked: boolean): void {
        this.groceries.update(items => items.map(item => (item.name === name ? { ...item, checked } : item)));
    }
}
