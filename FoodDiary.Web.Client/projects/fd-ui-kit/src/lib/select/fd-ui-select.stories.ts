import type { Meta, StoryObj } from '@storybook/angular-vite';

import { FdUiSelectComponent } from './fd-ui-select';

const meta: Meta<FdUiSelectComponent<string>> = {
    title: 'Components/Select',
    component: FdUiSelectComponent,
    tags: ['autodocs'],
    argTypes: {
        appearance: { control: 'select', options: ['field', 'text'] },
        label: { control: 'text' },
        floatLabel: { control: 'select', options: ['auto', 'always'] },
        placeholder: { control: 'text' },
        prefixIcon: { control: 'text' },
        prefixIconColor: { control: 'text' },
        error: { control: 'text' },
        required: { control: 'boolean' },
        size: { control: 'select', options: ['sm', 'md', 'lg'] },
        fillColor: { control: 'color' },
    },
};

export default meta;
type Story = StoryObj<FdUiSelectComponent<string>>;

const mealOptions = [
    { value: 'breakfast', label: 'Breakfast' },
    { value: 'lunch', label: 'Lunch' },
    { value: 'dinner', label: 'Dinner' },
    { value: 'snack', label: 'Snack' },
];

export const Default: Story = {
    args: {
        label: 'Meal Type',
        placeholder: 'Select meal',
        options: mealOptions,
        size: 'md',
    },
};

export const WithHints: Story = {
    args: {
        label: 'Activity Level',
        placeholder: 'Select activity',
        options: [
            { value: 'sedentary', label: 'Sedentary', hint: 'Little or no exercise' },
            { value: 'light', label: 'Light', hint: '1-3 days/week' },
            { value: 'moderate', label: 'Moderate', hint: '3-5 days/week' },
            { value: 'active', label: 'Active', hint: '6-7 days/week' },
        ],
        size: 'md',
    },
};

export const Activity: Story = {
    args: {
        ...WithHints.args,
        floatLabel: 'always',
        prefixIcon: 'monitor_heart',
        prefixIconColor: 'var(--fd-color-teal-700)',
    },
};

export const WithError: Story = {
    args: {
        label: 'Category',
        placeholder: 'Select category',
        options: mealOptions,
        error: 'Category is required',
        size: 'md',
    },
};

export const Required: Story = {
    args: {
        label: 'Meal Type',
        placeholder: 'Select meal',
        options: mealOptions,
        required: true,
        size: 'md',
    },
};

export const Small: Story = {
    args: {
        label: 'Size',
        placeholder: 'Select',
        options: mealOptions,
        size: 'sm',
    },
};

export const Large: Story = {
    args: {
        label: 'Size',
        placeholder: 'Select',
        options: mealOptions,
        size: 'lg',
    },
};

export const Text: Story = {
    args: {
        appearance: 'text',
        ariaLabel: 'Sort recipes',
        value: 'newest',
        options: [
            { value: 'newest', label: 'Newest first' },
            { value: 'fastest', label: 'Quickest first' },
            { value: 'name', label: 'By name' },
        ],
    },
};
