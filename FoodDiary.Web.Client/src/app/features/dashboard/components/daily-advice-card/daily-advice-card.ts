import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardSurfaceDirective, FdUiIconComponent } from 'fd-ui-kit';

import { DashboardWidgetFrameComponent } from '../../../../components/shared/dashboard-widget-frame/dashboard-widget-frame';
import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import type { DailyAdvice } from '../../../../shared/models/daily-advice.data';

const categoryIcons = new Map<string, string>([
    ['hydration', 'water_drop'],
    ['protein', 'egg'],
    ['prep', 'restaurant_menu'],
    ['movement', 'fitness_center'],
    ['planning', 'event_note'],
    ['balanced-eating', 'restaurant'],
    ['plant-foods', 'eco'],
    ['protein-and-fats', 'egg'],
    ['food-safety', 'health_and_safety'],
    ['shopping-and-labels', 'shopping_cart'],
    ['food-literacy', 'menu_book'],
    ['meal-planning', 'calendar_today'],
    ['everyday-movement', 'monitor_heart'],
    ['sleep-and-rest', 'bedtime'],
    ['sustainable-habits', 'repeat'],
    ['budget-friendly', 'payments'],
    ['eating-out', 'restaurant_menu'],
    ['busy-days', 'schedule'],
    ['eating-comfort', 'mood'],
]);

@Component({
    selector: 'fd-daily-advice-card',
    imports: [FdUiCardSurfaceDirective, FdUiIconComponent, TranslatePipe, DashboardWidgetFrameComponent, SkeletonComponent],
    templateUrl: './daily-advice-card.html',
    styleUrl: './daily-advice-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DailyAdviceCardComponent {
    public readonly advice = input.required<DailyAdvice | null>();
    public readonly isLoading = input.required<boolean>();

    protected readonly adviceState = computed(() => {
        const advice = this.advice();
        if (advice === null || advice.value.trim().length === 0) {
            return null;
        }

        const tag = advice.tag?.trim().toLowerCase() ?? '';
        const icon = categoryIcons.get(tag);
        return {
            value: advice.value,
            category: icon === undefined ? null : { icon, key: `DASHBOARD.ADVICE_TAGS.${tag.toUpperCase()}` },
        };
    });
}
