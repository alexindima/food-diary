import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import type { FdUiBarChartReferenceLineView } from './fd-ui-bar-chart.types';

@Component({
    selector: 'fd-ui-bar-chart-surface',
    templateUrl: './fd-ui-bar-chart-surface.html',
    styleUrl: './fd-ui-bar-chart-surface.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FdUiBarChartSurfaceComponent {
    public readonly tickLabels = input.required<readonly string[]>();
    public readonly referenceLineViews = input.required<readonly FdUiBarChartReferenceLineView[]>();
}
