import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { injectCurrentLanguage } from '../../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../../shared/i18n/localized-number.pipe';
import { roundNutrient } from '../../../../../../shared/lib/nutrition-form.utils';
import type { MealPlanDayViewModel, MealPlanMealViewModel } from '../../../../lib/meal-plan-view.mapper';
import { imageFor, type MenuDay, type MenuMeal, type MenuProduct, menuProducts, servingLabel } from '../../../../lib/plan-calendar';

function productComparison(product: MenuProduct): { amount: number; unitKey: string; calories: number | null } | null {
    const entry = product.entry;
    if (entry === null) {
        return null;
    }
    const calories =
        entry.caloriesPerBase !== null && entry.baseAmount > 0
            ? roundNutrient(entry.caloriesPerBase * (entry.amount / entry.baseAmount))
            : null;
    const plannedEnergy = typeof product.calories === 'number' ? Math.round(product.calories) : null;
    const loggedEnergy = calories === null ? null : Math.round(calories);
    return loggedEnergy !== plannedEnergy || entry.amount !== product.amount || entry.unit !== product.unit
        ? { amount: entry.amount, unitKey: `GENERAL.UNITS.${entry.unit}`, calories }
        : null;
}

@Component({
    selector: 'fd-meal-plan-detail-days',
    imports: [NgOptimizedImage, FdUiCardComponent, FdUiIconComponent, LocalizedNumberPipe, TranslatePipe, FdUiButtonComponent],
    templateUrl: './meal-plan-detail-days.html',
    styleUrl: './meal-plan-detail-days.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealPlanDetailDaysComponent {
    protected readonly language = injectCurrentLanguage();
    public readonly days = input<MealPlanDayViewModel[]>([]);
    public readonly selected = input<MenuDay | null>(null);
    public readonly blocked = input(false);
    public readonly editable = input(false);
    public readonly addRecipe = output();
    public readonly error = input(false);
    public readonly openMeal = output<MenuMeal>();
    public readonly openProduct = output<MenuProduct>();
    public readonly retry = output();
    private readonly menu = computed(() => {
        const selected = this.selected();
        return selected !== null
            ? [selected]
            : this.days().map(day => ({
                  number: day.dayNumber,
                  date: '',
                  caption: '',
                  dateLabel: '',
                  today: false,
                  count: 0,
                  fullyLogged: false,
                  hasUnavailableMeals: day.hasUnavailableMeals === true,
                  products: menuProducts(day.products),
                  meals: day.meals.map(meal => ({
                      ...meal,
                      entry: null,
                      comparison: null,
                      image: imageFor(meal),
                      servingLabel: servingLabel(meal.servings, this.language()),
                  })),
              }));
    });
    protected readonly displayed = computed(() =>
        this.menu().map(day => ({
            ...day,
            products: (day.products ?? []).map(product => ({ product, comparison: productComparison(product) })),
        })),
    );
    public readonly addingMealId = input<string | null>(null);
    public readonly hasMealDraft = input(false);
    public readonly addMeal = output<MealPlanMealViewModel>();
    public readonly addProduct = output<MenuProduct>();
}
