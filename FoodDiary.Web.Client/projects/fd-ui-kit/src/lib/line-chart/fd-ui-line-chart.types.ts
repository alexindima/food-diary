export type FdUiLineChartXAxisLabelLayout = 'angled' | 'stacked';

export type FdUiLineChartReferenceLine = {
    value: number;
    label?: string;
    color?: string;
    lineStyle?: 'solid' | 'dashed';
    outOfRangeBehavior?: 'clamp' | 'hide';
    edgePaddingRatio?: number;
};

export type FdUiLineChartPointViewModel = {
    label: string;
    showMarker?: boolean;
    seriesLabel: string;
    value: number;
    x: number;
    y: number;
    xPercent: string;
    yPercent: string;
    color: string;
    tooltip: string;
};

export type FdUiLineChartPointGroup = [FdUiLineChartPointViewModel, ...FdUiLineChartPointViewModel[]];

export type FdUiLineChartSeriesViewModel = {
    label: string;
    color: string;
    fillColor: string;
    points: readonly FdUiLineChartPointViewModel[];
    paths: readonly string[];
    areaPaths: readonly string[];
};

export type FdUiLineChartReferenceLineViewModel = {
    label: string | null;
    color: string;
    lineStyle: 'solid' | 'dashed';
    y: number;
    yPercent: string;
    edge: 'top' | 'inside' | 'bottom';
    outsideRange: boolean;
};

export type FdUiLineChartBounds = {
    left: number;
    right: number;
    top: number;
    bottom: number;
};
