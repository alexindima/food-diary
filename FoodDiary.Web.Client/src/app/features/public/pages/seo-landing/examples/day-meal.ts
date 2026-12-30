import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

import type { sampleServing } from '../../../lib/meal-samples';

type DayMeal = { slot: string; time: string; food: ReturnType<typeof sampleServing>; changed: boolean };

@Component({
    selector: 'fd-day-meal',
    imports: [NgOptimizedImage, TranslatePipe],
    templateUrl: './day-meal.html',
    styleUrl: './day-meal.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DayMealComponent {
    private readonly translate = inject(TranslateService);
    public readonly row = input.required<DayMeal>();
    public readonly presentation = input.required<'timeline' | 'macros' | 'photo'>();
    protected readonly nutrients = computed(() => {
        this.translate.currentLang();
        const { protein, fat, carbs } = this.row().food;
        const grams = this.translate.instant('SEO_PAGE.G');
        return [
            { label: this.translate.instant('SEO_PAGE.PROTEIN'), value: protein },
            { label: this.translate.instant('SEO_PAGE.FAT'), value: fat },
            { label: this.translate.instant('SEO_PAGE.CARBS'), value: carbs },
        ].map(item => ({ ...item, description: `${item.label} ${item.value} ${grams}` }));
    });
}
