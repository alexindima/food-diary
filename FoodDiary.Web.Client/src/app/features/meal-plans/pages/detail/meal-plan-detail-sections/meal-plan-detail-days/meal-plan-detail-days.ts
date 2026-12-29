import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { injectCurrentLanguage } from '../../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../../shared/i18n/localized-number.pipe';
import type { MealPlanDayViewModel, MealPlanMealViewModel } from '../../../../lib/meal-plan-view.mapper';
import { imageFor, type MenuDay, type MenuMeal, servingLabel } from '../../../../lib/plan-calendar';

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
    public readonly retry = output();
    protected readonly displayed = computed(() => {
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
                  meals: day.meals.map(meal => ({
                      ...meal,
                      entry: null,
                      comparison: null,
                      image: imageFor(meal),
                      servingLabel: servingLabel(meal.servings, this.language()),
                  })),
              }));
    });
    public readonly addingMealId = input<string | null>(null);
    public readonly hasMealDraft = input(false);
    public readonly addMeal = output<MealPlanMealViewModel>();
}
