import type { Meta, StoryObj } from '@storybook/angular-vite';

import { DEFAULT_HUNGER_LEVELS, FdUiSatietyScaleComponent } from './fd-ui-satiety-scale';

const meta: Meta<FdUiSatietyScaleComponent> = {
    title: 'Components/SatietyScale',
    component: FdUiSatietyScaleComponent,
    tags: ['autodocs'],
    argTypes: {
        label: { control: 'text' },
        hint: { control: 'text' },
        error: { control: 'text' },
        required: { control: 'boolean' },
        layout: { control: 'select', options: ['grid', 'vertical'] },
    },
};

export default meta;
type Story = StoryObj<FdUiSatietyScaleComponent>;

export const Grid: Story = {
    args: {
        label: 'How hungry are you?',
        levels: DEFAULT_HUNGER_LEVELS,
        layout: 'grid',
    },
};

export const Vertical: Story = {
    args: {
        label: 'Satiety Level',
        layout: 'vertical',
    },
};

export const WithHint: Story = {
    args: {
        label: 'How hungry are you?',
        levels: DEFAULT_HUNGER_LEVELS,
        hint: 'Rate from 1 (not hungry) to 5 (very hungry)',
        layout: 'grid',
    },
};

export const WithError: Story = {
    args: {
        label: 'Satiety',
        error: 'Please select your satiety level',
        layout: 'grid',
    },
};

export const Required: Story = {
    args: {
        label: 'Hunger Level',
        levels: DEFAULT_HUNGER_LEVELS,
        required: true,
        layout: 'grid',
    },
};

export const WithValue: Story = {
    render: () => ({
        template: '<fd-ui-satiety-scale label="Current level" layout="grid" [value]="5"></fd-ui-satiety-scale>',
    }),
};
