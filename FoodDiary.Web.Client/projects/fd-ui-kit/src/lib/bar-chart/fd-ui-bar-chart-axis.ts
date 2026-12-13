import { ChangeDetectionStrategy, Component, input } from '@angular/core';

@Component({
    selector: 'fd-ui-bar-chart-axis',
    templateUrl: './fd-ui-bar-chart-axis.html',
    styleUrl: './fd-ui-bar-chart-axis.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FdUiBarChartAxisComponent {
    public readonly axisUnit = input.required<string>();
    public readonly tickLabels = input.required<readonly string[]>();
}
