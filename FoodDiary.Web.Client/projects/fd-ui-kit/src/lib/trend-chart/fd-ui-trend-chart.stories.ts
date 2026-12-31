import { computed, signal } from '@angular/core';
import type { Meta, StoryObj } from '@storybook/angular-vite';

import { FdUiTrendChartComponent } from './fd-ui-trend-chart';

const week = [
    { label: 'Wed\n16', energy: { Protein: 372, Fat: 540, Carbohydrates: 436, Fiber: 36 }, fiber: 18 },
    { label: 'Thu\n17', energy: { Protein: 520, Fat: 936, Carbohydrates: 739, Fiber: 62 }, fiber: 31 },
    { label: 'Fri\n18', energy: null, fiber: null },
    { label: 'Sat\n19', energy: { Protein: 308, Fat: 360, Carbohydrates: 167, Fiber: 22 }, fiber: 11 },
    { label: 'Sun\n20', energy: { Protein: 560, Fat: 1143, Carbohydrates: 941, Fiber: 74 }, fiber: 37 },
    { label: 'Mon\n21', energy: { Protein: 584, Fat: 657, Carbohydrates: 508, Fiber: 42 }, fiber: 21 },
    { label: 'Tue\n22', energy: { Protein: 500, Fat: 1071, Carbohydrates: 848, Fiber: 54 }, fiber: 27 },
];

const nutrients = ['Protein', 'Fat', 'Carbohydrates', 'Fiber'] as const;
const tones = {
    Protein: 'var(--fd-color-nutrition-plot-proteins)',
    Fat: 'var(--fd-color-nutrition-plot-fats)',
    Carbohydrates: 'var(--fd-color-nutrition-plot-carbs)',
    Fiber: 'var(--fd-color-nutrition-plot-fiber)',
};

const meta: Meta<FdUiTrendChartComponent> = {
    title: 'Components/Charts/Trend Chart',
    component: FdUiTrendChartComponent,
    tags: ['autodocs'],
    args: { dense: false, showValues: true, multipleLines: false, connectReferenceGaps: false, allowZeroReference: false },
    render: args => {
        const selected = signal(args.categories.length - 1);
        return {
            props: {
                ...args,
                referenceValues: args.referenceValues ?? null,
                comparisonValues: args.comparisonValues ?? null,
                selected,
                data: computed(() => args.categories.map((item, index) => ({ ...item, highlighted: selected() === index }))),
            },
            template: `
                <fd-ui-trend-chart
                    [title]="title"
                    [mode]="mode"
                    [axisUnit]="axisUnit"
                    [referenceValue]="referenceValue"
                    [referenceValues]="referenceValues"
                    [allowZeroReference]="allowZeroReference"
                    [connectReferenceGaps]="connectReferenceGaps"
                    [categories]="data()"
                    [dense]="dense"
                    [showValues]="showValues"
                    [multipleLines]="multipleLines"
                    [comparisonValues]="comparisonValues"
                    (categorySelected)="selected.set($event)"
                />
            `,
        };
    },
};
export default meta;
type Story = StoryObj<FdUiTrendChartComponent>;

export const Composition: Story = {
    args: {
        title: 'Food energy by day',
        mode: 'bars',
        axisUnit: 'kcal',
        referenceValue: 2258,
        categories: week.map(day => ({
            label: day.label,
            values: nutrients.map(label => ({ label, value: day.energy?.[label] ?? null, color: tones[label] })),
        })),
    },
};

export const EmptyPeriod: Story = {
    args: {
        ...Composition.args,
        categories: week.map(day => ({ label: day.label, values: [] })),
    },
    render: args => ({
        props: args,
        template: `
            <fd-ui-trend-chart [title]="title" [categories]="categories" [axisUnit]="axisUnit" [referenceValue]="referenceValue">
                <em fdTrendReferenceLabel>Goal {{ referenceValue }} kcal</em>
            </fd-ui-trend-chart>
        `,
    }),
};

const lightDay = 1900;
const regularDay = 2100;
const activeDay = 2400;

export const DailyTargets: Story = {
    args: {
        ...Composition.args,
        referenceValues: [lightDay, lightDay, 0, null, regularDay, regularDay, activeDay],
        allowZeroReference: true,
        connectReferenceGaps: true,
    },
};

export const LineWithGap: Story = {
    args: {
        title: 'Fiber',
        mode: 'line',
        axisUnit: 'g',
        referenceValue: 11,
        categories: week.map(day => ({
            label: day.label,
            values: [{ label: 'Fiber', value: day.fiber, color: tones.Fiber }],
        })),
    },
};

const kcalPerGram = { Protein: 4, Fat: 9, Carbohydrates: 4 };
export const IndependentLines: Story = {
    args: {
        title: 'Macronutrients by day',
        mode: 'line',
        multipleLines: true,
        axisUnit: 'g',
        categories: week.map(day => ({
            label: day.label,
            values: nutrients
                .filter(key => key !== 'Fiber')
                .map(label => ({
                    label,
                    value: day.energy === null ? null : day.energy[label] / kcalPerGram[label],
                    color: tones[label],
                })),
        })),
    },
};

const previousWeek = [...week].reverse();

export const PreviousPeriod: Story = {
    args: {
        title: 'Energy by day',
        mode: 'bars',
        axisUnit: 'kcal',
        referenceValue: lightDay,
        comparisonValues: previousWeek.map(day =>
            day.energy === null ? null : Object.values(day.energy).reduce((sum, value) => sum + value, 0),
        ),
        categories: week.map(day => ({
            label: day.label.split('\n')[1] ?? '',
            values: nutrients.map(label => ({ label, value: day.energy?.[label] ?? null, color: tones[label] })),
        })),
    },
};

export const PreviousPeriodLine: Story = {
    args: { ...LineWithGap.args, comparisonValues: previousWeek.map(day => day.fiber) },
};
