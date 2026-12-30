import { LowerCasePipe, NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import type { DiaryPlanItem } from '../../lib/diary-plan.facade';

@Component({
    selector: 'fd-diary-plan-item',
    imports: [
        LowerCasePipe,
        NgOptimizedImage,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiIconComponent,
        LocalizedNumberPipe,
    ],
    templateUrl: './diary-plan-item.html',
    styleUrl: './diary-plan-item.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DiaryPlanItemComponent {
    protected readonly language = injectCurrentLanguage();
    public readonly item = input.required<DiaryPlanItem>();
    public readonly remainingCalories = input.required<number | null>();
    public readonly busy = input.required<boolean>();
    public readonly skip = output();
    public readonly preview = output();

    protected readonly forecast = computed(() => {
        const remaining = this.remainingCalories();
        const { source, readonly } = this.item();
        const calories = source.calories;
        if (readonly || remaining === null || typeof calories !== 'number' || !Number.isFinite(remaining - calories)) {
            return null;
        }
        const after = Math.round(remaining - calories);
        const key = after === 0 ? 'MEAL_PLANS.DIARY.GOAL' : after > 0 ? 'MEAL_PLANS.DIARY.REMAINING' : 'MEAL_PLANS.DIARY.OVER';
        return { key, amount: Math.abs(after) };
    });
}
