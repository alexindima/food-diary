export type FdUiBarChartItem = {
    label: string;
    value: number;
    color?: string;
};

export type FdUiBarChartValue = {
    label: string;
    value: number | null;
    color?: string;
};

export type FdUiBarChartCategory = {
    label: string;
    ariaLabel?: string;
    highlighted?: boolean;
    values: readonly FdUiBarChartValue[];
};

export type FdUiBarChartReferenceLine = {
    value: number;
    label?: string;
    color?: string;
    labelPlacement?: 'inside' | 'outside';
};

export type FdUiBarChartLayout = 'single' | 'grouped' | 'stacked';
export type FdUiBarChartHorizontalEdgeInset = 'default' | 'none';

export type FdUiBarChartItemViewModel = {
    label: string;
    value: number;
    color: string;
    height: number;
    x: number;
    y: number;
    width: number;
    tooltip: string;
};

export type FdUiBarChartGridLine = {
    y: number;
};

export type FdUiBarChartCategoryView = FdUiBarChartCategory & {
    ariaLabel: string;
    values: ReadonlyArray<FdUiBarChartValue & { height: number; color: string }>;
};

export type FdUiBarChartReferenceLineView = FdUiBarChartReferenceLine & {
    color: string;
    top: number;
    labelAtTop: boolean;
};

export type FdUiBarChartFrame = {
    viewBox: string;
    chartBottom: number;
    gridLines: readonly FdUiBarChartGridLine[];
};
