import type { Meta, StoryObj } from '@storybook/angular-vite';

import { FdUiPieChartComponent } from './fd-ui-pie-chart';

const meta: Meta<FdUiPieChartComponent> = {
    title: 'Components/Charts/Pie Chart',
    component: FdUiPieChartComponent,
    tags: ['autodocs'],
    args: {
        segments: [
            { label: 'Protein', value: 100, color: 'var(--fd-color-nutrition-proteins)' },
            { label: 'Fat', value: 90, color: 'var(--fd-color-nutrition-fats)' },
            { label: 'Carbohydrates', value: 120, color: 'var(--fd-color-nutrition-carbs)' },
        ],
    },
};

export default meta;
type Story = StoryObj<FdUiPieChartComponent>;

export const Default: Story = {};

export const CompactDonut: Story = {
    args: { title: '310 kcal', compact: true, showLegend: false },
    render: args => ({
        props: args,
        template: `
            <fd-ui-pie-chart style="width: 120px" [segments]="segments" [title]="title" [compact]="compact" [showLegend]="showLegend">
                <span>{{ title }}</span>
            </fd-ui-pie-chart>
        `,
    }),
};
