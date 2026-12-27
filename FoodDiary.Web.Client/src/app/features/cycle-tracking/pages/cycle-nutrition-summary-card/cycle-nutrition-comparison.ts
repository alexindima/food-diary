import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import type { CycleNutritionSummaryViewModel } from '../cycle-tracking-page-lib/cycle-tracking-page.types';

const requiredComparableCycles = 3;

@Component({
    selector: 'fd-cycle-nutrition-comparison',
    imports: [NgOptimizedImage, TranslatePipe, FdUiIconComponent],
    templateUrl: './cycle-nutrition-comparison.html',
    styleUrl: './cycle-nutrition-comparison.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleNutritionComparisonComponent {
    public readonly item = input.required<CycleNutritionSummaryViewModel>();

    protected readonly steps = Array.from({ length: requiredComparableCycles }, (_, index) => index + 1);
    protected readonly showDayCounts = computed(() => {
        const { loggedCycleDays, daysWithMeals, bleedingDays } = this.item().summary;
        return loggedCycleDays > 0 || daysWithMeals > 0 || bleedingDays > 0;
    });
}
