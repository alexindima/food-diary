import type { Meta, StoryObj } from '@storybook/angular-vite';

import { FdUiNutrientInputComponent } from './fd-ui-nutrient-input';

const meta: Meta<FdUiNutrientInputComponent> = {
    title: 'Components/NutrientInput',
    component: FdUiNutrientInputComponent,
    tags: ['autodocs'],
    argTypes: {
        label: { control: 'text' },
        icon: { control: 'text' },
        placeholder: { control: 'text' },
        type: { control: 'select', options: ['text', 'number'] },
        size: { control: 'select', options: ['sm', 'md', 'lg'] },
        variant: { control: 'select', options: ['tinted', 'outline'] },
        tintColor: { control: 'color' },
        textColor: { control: 'color' },
        unitLabel: { control: 'text' },
        valueAlign: { control: 'select', options: ['center', 'left'] },
        labelUppercase: { control: 'boolean' },
        required: { control: 'boolean' },
        readonly: { control: 'boolean' },
        error: { control: 'text' },
        step: { control: 'text' },
        min: { control: 'text' },
        max: { control: 'text' },
    },
};

export default meta;
type Story = StoryObj<FdUiNutrientInputComponent>;

export const Default: Story = {
    args: {
        label: 'Calories',
        placeholder: '0',
        type: 'number',
        size: 'md',
        variant: 'tinted',
    },
};

export const Calories: Story = {
    args: {
        label: 'Calories',
        icon: 'local_fire_department',
        tintColor: 'var(--fd-color-nutrition-calories-fill)',
        textColor: 'var(--fd-color-nutrition-calories-text)',
        unitLabel: 'kcal',
        variant: 'tinted',
        size: 'md',
    },
};

export const Proteins: Story = {
    args: {
        label: 'Proteins',
        icon: 'fitness_center',
        tintColor: 'var(--fd-color-nutrition-proteins-fill)',
        textColor: 'var(--fd-color-nutrition-proteins-text)',
        unitLabel: 'g',
        variant: 'tinted',
        size: 'md',
    },
};

export const Fats: Story = {
    args: {
        label: 'Fats',
        icon: 'water_drop',
        tintColor: 'var(--fd-color-nutrition-fats-fill)',
        textColor: 'var(--fd-color-nutrition-fats-text)',
        unitLabel: 'g',
        variant: 'tinted',
        size: 'md',
    },
};

export const Carbs: Story = {
    args: {
        label: 'Carbs',
        icon: 'grain',
        tintColor: 'var(--fd-color-nutrition-carbs-fill)',
        textColor: 'var(--fd-color-nutrition-carbs-text)',
        unitLabel: 'g',
        variant: 'tinted',
        size: 'md',
    },
};

export const OutlineVariant: Story = {
    args: {
        label: 'Weight',
        unitLabel: 'g',
        variant: 'outline',
        size: 'md',
    },
};

export const Small: Story = {
    args: {
        label: 'Value',
        variant: 'tinted',
        size: 'sm',
    },
};

export const Large: Story = {
    args: {
        label: 'Value',
        variant: 'tinted',
        size: 'lg',
    },
};

export const WithError: Story = {
    args: {
        label: 'Calories',
        error: 'Value is required',
        variant: 'tinted',
        size: 'md',
    },
};

export const Readonly: Story = {
    render: () => ({
        template:
            '<fd-ui-nutrient-input label="Total" [value]="350" unitLabel="kcal" [readonly]="true" tintColor="var(--fd-color-nutrition-calories-fill)" textColor="var(--fd-color-nutrition-calories-text)"></fd-ui-nutrient-input>',
    }),
};

export const NutritionGroup: Story = {
    render: () => ({
        template: `
            <div class="fd-grid fd-gap-control" style="grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));">
                <fd-ui-nutrient-input label="Calories" icon="local_fire_department" [value]="2100" unitLabel="kcal" tintColor="var(--fd-color-nutrition-calories-fill)" textColor="var(--fd-color-nutrition-calories-text)"></fd-ui-nutrient-input>
                <fd-ui-nutrient-input label="Proteins" icon="fitness_center" [value]="85" unitLabel="g" tintColor="var(--fd-color-nutrition-proteins-fill)" textColor="var(--fd-color-nutrition-proteins-text)"></fd-ui-nutrient-input>
                <fd-ui-nutrient-input label="Fats" icon="water_drop" [value]="70" unitLabel="g" tintColor="var(--fd-color-nutrition-fats-fill)" textColor="var(--fd-color-nutrition-fats-text)"></fd-ui-nutrient-input>
                <fd-ui-nutrient-input label="Carbs" icon="grain" [value]="250" unitLabel="g" tintColor="var(--fd-color-nutrition-carbs-fill)" textColor="var(--fd-color-nutrition-carbs-text)"></fd-ui-nutrient-input>
            </div>
        `,
    }),
};

export const NarrowNutritionGroup: Story = {
    render: () => ({
        template: `
            <div class="fd-grid fd-gap-control" style="width: 20rem; max-width: 100%; grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr));">
                <fd-ui-nutrient-input label="C" icon="grain" [value]="38.75" unitLabel="g" [readonly]="true" />
                <fd-ui-nutrient-input label="Клетчатка" icon="spa" [value]="2.5" unitLabel="г" [readonly]="true" />
                <fd-ui-nutrient-input label="Alcohol" icon="wine_bar" [value]="1234.56" unitLabel="g" />
            </div>
        `,
    }),
};
