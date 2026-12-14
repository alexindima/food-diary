import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import type { FdUiLineChartBounds, FdUiLineChartReferenceLineViewModel, FdUiLineChartSeriesViewModel } from './fd-ui-line-chart.types';
import { LINE_CHART_VIEWBOX_HEIGHT, LINE_CHART_VIEWBOX_WIDTH } from './fd-ui-line-chart-geometry';

type FdUiLineChartGridSegment = {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
};

type FdUiLineChartAreaSegment = {
    path: string;
    fill: string;
};

type FdUiLineChartLineSegment = {
    path: string;
    color: string;
};

@Component({
    selector: 'fd-ui-line-chart-plot',
    templateUrl: './fd-ui-line-chart-plot.html',
    styleUrl: './fd-ui-line-chart-plot.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FdUiLineChartPlotComponent {
    public readonly bounds = input.required<FdUiLineChartBounds>();
    public readonly xTicks = input.required<ReadonlyArray<{ x: number }>>();
    public readonly yTicks = input.required<ReadonlyArray<{ y: number }>>();
    public readonly series = input.required<readonly FdUiLineChartSeriesViewModel[]>();
    public readonly references = input.required<readonly FdUiLineChartReferenceLineViewModel[]>();
    public readonly showGrid = input(false);
    public readonly showArea = input(false);

    protected readonly viewBox = `0 0 ${LINE_CHART_VIEWBOX_WIDTH} ${LINE_CHART_VIEWBOX_HEIGHT}`;
    protected readonly gridSegments = computed<readonly FdUiLineChartGridSegment[]>(() => {
        if (!this.showGrid()) {
            return [];
        }

        const { left, right, top, bottom } = this.bounds();
        const horizontal = this.yTicks().map(line => ({ x1: left, y1: line.y, x2: right, y2: line.y }));
        const vertical = this.xTicks().map(line => ({ x1: line.x, y1: top, x2: line.x, y2: bottom }));

        return [...horizontal, ...vertical];
    });
    protected readonly areaSegments = computed<readonly FdUiLineChartAreaSegment[]>(() => {
        if (!this.showArea()) {
            return [];
        }

        return this.series().flatMap(series => series.areaPaths.map(path => ({ path, fill: series.fillColor })));
    });
    protected readonly lineSegments = computed<readonly FdUiLineChartLineSegment[]>(() =>
        this.series().flatMap(series => series.paths.map(path => ({ path, color: series.color }))),
    );
}
