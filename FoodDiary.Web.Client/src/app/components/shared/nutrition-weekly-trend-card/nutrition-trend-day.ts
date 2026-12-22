import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent, FdUiLineChartComponent } from 'fd-ui-kit';

import type { TrendDay, TrendNutrient } from './nutrition-trend-view';

@Component({
    selector: 'fd-nutrition-trend-day',
    imports: [FdUiIconComponent, FdUiLineChartComponent, RouterLink, TranslatePipe],
    templateUrl: './nutrition-trend-day.html',
    styleUrl: './nutrition-trend-day.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NutritionTrendDayComponent {
    public readonly day = input.required<TrendDay>();
    public readonly currentDateKey = input.required<string | null>();
    public readonly active = input.required<TrendNutrient | null>();
    public readonly nutrientSelected = output<TrendNutrient>();
}
