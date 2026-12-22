import type { Meta, StoryObj } from '@storybook/angular-vite';

import { FdUiLineChartComponent } from './fd-ui-line-chart';

const meta: Meta<FdUiLineChartComponent> = {
    title: 'Components/Charts/Line Chart',
    component: FdUiLineChartComponent,
    tags: ['autodocs'],
    parameters: {
        docs: {
            description: {
                component: 'Use --fd-line-chart-point-size to adjust marker diameter for compact sparklines. The default is 10px.',
            },
        },
    },
    argTypes: {
        title: { control: 'text' },
        emptyLabel: { control: 'text' },
        lineColor: { control: 'text' },
        fillColor: { control: 'text' },
        showArea: { control: 'boolean' },
        showPoints: { control: 'boolean' },
        showAxisLabels: { control: 'boolean' },
        showGrid: { control: 'boolean' },
        referenceLines: { control: 'object' },
    },
};

export default meta;
type Story = StoryObj<FdUiLineChartComponent>;

export const Default: Story = {
    args: {
        title: 'Weight trend',
        points: [
            { label: 'Mon', value: 82.4 },
            { label: 'Tue', value: 82.1 },
            { label: 'Wed', value: 81.9 },
            { label: 'Thu', value: 82 },
            { label: 'Fri', value: 81.6 },
            { label: 'Sat', value: 81.4 },
            { label: 'Sun', value: 81.2 },
        ],
        showArea: true,
        showPoints: true,
    },
};

export const Sparkline: Story = {
    args: {
        density: 'sparkline',
        title: 'Calories',
        points: [
            { label: '1', value: 1450 },
            { label: '2', value: 1620 },
            { label: '3', value: null },
            { label: '4', value: 1710 },
            { label: '5', value: 1510, showMarker: true },
            { label: '6', value: 1880 },
        ],
        showArea: false,
        connectNulls: false,
        showPoints: false,
    },
};

export const AxisLabels: Story = {
    args: {
        title: 'Calories',
        points: [
            { label: '20 мая', value: 0 },
            { label: '21 мая', value: 0 },
            { label: '22 мая', value: 0 },
            { label: '24 мая', value: 0 },
            { label: '25 мая', value: 0 },
            { label: '26 мая', value: 0 },
        ],
        defaultMaxValue: 2000,
        valueSuffix: 'ккал',
        axisDecimalPlaces: 0,
        showArea: true,
        showAxisLabels: true,
        showGrid: true,
        showPoints: true,
    },
};

export const WithReferenceLine: Story = {
    args: {
        title: 'Weight trend',
        points: [
            { label: 'May 1', value: 82 },
            { label: 'May 8', value: 80.5 },
            { label: 'May 15', value: 79 },
        ],
        referenceLines: [{ value: 75, label: 'Goal: 75 kg' }],
        valueSuffix: 'kg',
        showAxisLabels: true,
        showGrid: true,
    },
};

export const Large: Story = {
    args: { ...WithReferenceLine.args, size: 'large', xAxisLabelLayout: 'stacked', verticalEdgeInset: 'none' },
};

export const MultiSeries: Story = {
    args: {
        title: 'Nutrients',
        series: [
            {
                label: 'Proteins',
                color: '#3b82f6',
                points: [
                    { label: 'May', value: 0 },
                    { label: 'June', value: 0 },
                    { label: 'July', value: 12 },
                    { label: 'Aug.', value: 0 },
                    { label: 'Sept.', value: 14 },
                ],
            },
            {
                label: 'Fats',
                color: '#fde68a',
                points: [
                    { label: 'May', value: 0 },
                    { label: 'June', value: 4 },
                    { label: 'July', value: 10 },
                    { label: 'Aug.', value: 0 },
                    { label: 'Sept.', value: 12 },
                ],
            },
            {
                label: 'Carbs',
                color: '#10b981',
                points: [
                    { label: 'May', value: 0 },
                    { label: 'June', value: 0 },
                    { label: 'July', value: 24 },
                    { label: 'Aug.', value: 8 },
                    { label: 'Sept.', value: 0 },
                ],
            },
            {
                label: 'Fiber',
                color: '#7c3aed',
                points: [
                    { label: 'May', value: 0 },
                    { label: 'June', value: 1 },
                    { label: 'July', value: 0 },
                    { label: 'Aug.', value: 2 },
                    { label: 'Sept.', value: 0 },
                ],
            },
        ],
        defaultMaxValue: 100,
        valueSuffix: 'g',
        axisDecimalPlaces: 0,
        showArea: false,
        showAxisLabels: true,
        showGrid: true,
        showPoints: true,
    },
};

export const LocalizedBodyHistory: Story = {
    args: {
        title: 'Waist history',
        locale: 'ru',
        valueSuffix: 'см',
        showAxisLabels: true,
        showGrid: true,
        xAxisLabelLayout: 'stacked',
        points: [
            { label: '01\nиюн.', value: 83.5 },
            { label: '20\nиюн.', value: 82.1 },
        ],
        referenceLines: [{ value: 75, label: 'Цель: 75 см' }],
    },
};
