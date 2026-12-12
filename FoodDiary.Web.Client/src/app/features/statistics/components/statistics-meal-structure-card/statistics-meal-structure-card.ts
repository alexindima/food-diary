import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent } from 'fd-ui-kit';

import { DashboardWidgetFrameComponent } from '../../../../components/shared/dashboard-widget-frame/dashboard-widget-frame';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import type { StatisticsMealStructureData } from '../../models/statistics-dashboard-card.models';

@Component({
    selector: 'fd-statistics-meal-structure-card',
    imports: [DashboardWidgetFrameComponent, LocalizedNumberPipe, TranslatePipe, FdUiCardComponent],
    templateUrl: './statistics-meal-structure-card.html',
    styleUrl: './statistics-meal-structure-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatisticsMealStructureCardComponent {
    protected readonly locale = injectCurrentLanguage();
    public readonly data = input.required<StatisticsMealStructureData>();

    protected readonly items = computed(() =>
        this.data().items.map(item => ({
            ...item,
            labelKey: `STATISTICS.DASHBOARD.MEAL_STRUCTURE.MEALS.${item.key.toUpperCase()}`,
            segmentClass: `statistics-meal-structure-card__bar-segment statistics-meal-structure-card__bar-segment--${item.key}`,
            rowClass: `statistics-meal-structure-card__row statistics-meal-structure-card__row--${item.key}`,
        })),
    );
}
