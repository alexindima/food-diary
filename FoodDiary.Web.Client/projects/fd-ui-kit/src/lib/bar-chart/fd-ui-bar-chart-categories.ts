import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import type { FdUiBarChartCategoryView, FdUiBarChartLayout } from './fd-ui-bar-chart.types';

@Component({
    selector: 'fd-ui-bar-chart-categories',
    templateUrl: './fd-ui-bar-chart-categories.html',
    styleUrl: './fd-ui-bar-chart-categories.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FdUiBarChartCategoriesComponent {
    public readonly categoryViews = input.required<readonly FdUiBarChartCategoryView[]>();
    public readonly layout = input.required<FdUiBarChartLayout>();
    public readonly selectable = input.required<boolean>();
    public readonly categorySelected = output<number>();
}
