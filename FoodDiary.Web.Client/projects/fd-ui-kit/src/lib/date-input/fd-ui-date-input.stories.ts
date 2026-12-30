import type { Meta, StoryObj } from '@storybook/angular-vite';

import { fdUiAddLocalDays } from '../date/fd-ui-date.utils';
import { FdUiDateInputComponent } from './fd-ui-date-input';

const meta: Meta<FdUiDateInputComponent> = {
    title: 'Components/DateInput',
    component: FdUiDateInputComponent,
    tags: ['autodocs'],
    argTypes: {
        label: { control: 'text' },
        placeholder: { control: 'text' },
        todayLabel: { control: 'text' },
        yesterdayLabel: { control: 'text' },
        error: { control: 'text' },
        required: { control: 'boolean' },
        allowYearSelection: { control: 'boolean' },
        size: { control: 'select', options: ['sm', 'md', 'lg'] },
    },
};

export default meta;
type Story = StoryObj<FdUiDateInputComponent>;

export const Default: Story = {
    args: {
        label: 'Date',
        placeholder: 'Select date',
        size: 'md',
    },
};

export const WithValue: Story = {
    render: () => ({
        template: '<fd-ui-date-input label="Birth Date" [value]="\'2000-01-15\'"></fd-ui-date-input>',
    }),
};

export const TodayLabel: Story = {
    args: {
        label: 'Date',
        todayLabel: 'Today',
        value: new Date(),
    },
};

export const YesterdayLabel: Story = {
    args: {
        label: 'Date',
        todayLabel: 'Today',
        yesterdayLabel: 'Yesterday',
        value: fdUiAddLocalDays(new Date(), -1),
    },
};

export const WithError: Story = {
    args: {
        label: 'Entry Date',
        placeholder: 'Select date',
        error: 'Date is required',
        size: 'md',
    },
};

export const Required: Story = {
    args: {
        label: 'Measurement Date',
        placeholder: 'Required',
        required: true,
        size: 'md',
    },
};

export const Small: Story = {
    args: { label: 'Date', size: 'sm' },
};

export const Large: Story = {
    args: { label: 'Date', size: 'lg' },
};

export const Clearable: Story = {
    args: { label: 'Last login', value: '2026-07-24', clearAriaLabel: 'Clear last login date' },
};

export const Birthday: Story = {
    args: {
        label: 'Date of birth',
        allowManualInput: true,
        manualInputFormat: 'localized',
        allowYearSelection: true,
        latestDate: new Date(),
        invalidDateLabel: 'Enter a valid date of birth that is not in the future.',
        value: '1990-06-15',
    },
};
