import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import type { FdUiBarChartFrame, FdUiBarChartItemViewModel } from './fd-ui-bar-chart.types';

@Component({
    selector: 'fd-ui-bar-chart-single',
    templateUrl: './fd-ui-bar-chart-single.html',
    styleUrl: './fd-ui-bar-chart-single.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FdUiBarChartSingleComponent {
    public readonly itemViews = input.required<readonly FdUiBarChartItemViewModel[]>();
    public readonly showLabels = input.required<boolean>();
    public readonly emptyLabel = input.required<string>();
    public readonly frame = input.required<FdUiBarChartFrame>();
}
