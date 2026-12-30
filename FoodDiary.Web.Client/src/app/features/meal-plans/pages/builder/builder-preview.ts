import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { PlanBuilderFacade } from '../../lib/builder/plan-builder.facade';
import { MEAL_SLOTS, type Nutrition, totals } from '../../lib/builder/plan-draft';
import { servingLabel } from '../../lib/plan-calendar';
import type { MealPlanDay } from '../../models/meal-plan.data';
import type { PersonalPlanPreview } from '../../models/personal-plan';
import { BuilderNutritionComponent } from './builder-nutrition';

type PreviewDay = {
    number: number;
    nutrition: Nutrition;
    items: Array<{ id: string; label: string; name?: string | null; amount: number; unit: string }>;
};

function previewDay(day: MealPlanDay, language: string): PreviewDay {
    const products = day.products ?? [];
    const items = MEAL_SLOTS.flatMap(({ type, label }) => [
        ...day.meals
            .filter(meal => meal.mealType === type)
            .map(meal => ({
                id: meal.id,
                label,
                name: meal.recipeName,
                amount: meal.servings,
                unit: servingLabel(meal.servings, language),
            })),
        ...products
            .filter(product => product.mealType === type)
            .map(product => ({
                id: product.id,
                label,
                name: product.name,
                amount: product.amount,
                unit: `GENERAL.UNITS.${product.unit}`,
            })),
    ]);
    return { number: day.dayNumber, nutrition: totals([...day.meals, ...products]), items };
}

@Component({
    selector: 'fd-builder-preview',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiCardComponent, LocalizedNumberPipe, BuilderNutritionComponent],
    templateUrl: './builder-preview.html',
    styleUrl: './builder-preview.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BuilderPreviewComponent {
    protected readonly vm = inject(PlanBuilderFacade);
    protected readonly language = injectCurrentLanguage();
    public readonly preview = input.required<PersonalPlanPreview>();
    protected readonly days = computed(() =>
        this.preview()
            .plan.days.map(day => previewDay(day, this.language()))
            .filter(day => day.items.length > 0),
    );
}
