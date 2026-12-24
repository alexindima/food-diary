import { type Meta, moduleMetadata, type StoryObj } from '@storybook/angular-vite';

import { FdUiButtonComponent } from '../button/fd-ui-button';
import { FdUiInputComponent } from './fd-ui-input';

const meta: Meta<FdUiInputComponent> = {
    title: 'Components/Input',
    component: FdUiInputComponent,
    tags: ['autodocs'],
    argTypes: {
        label: { control: 'text' },
        placeholder: { control: 'text' },
        type: {
            control: 'select',
            options: ['text', 'number', 'password', 'email', 'tel'],
        },
        numberNormalizer: { control: false },
        error: { control: 'text' },
        required: { control: 'boolean' },
        readonly: { control: 'boolean' },
        disabled: { control: 'boolean' },
        maxLength: { control: 'number' },
        size: { control: 'select', options: ['sm', 'md', 'lg'] },
        prefixIcon: { control: 'text' },
        prefixIconColor: { control: 'text' },
        suffixButtonIcon: { control: 'text' },
        fillColor: { control: 'color' },
    },
};

export default meta;
type Story = StoryObj<FdUiInputComponent>;

export const Default: Story = {
    args: {
        label: 'Name',
        placeholder: 'Enter your name',
        size: 'md',
    },
};

export const WithValue: Story = {
    render: () => ({
        template: '<fd-ui-input label="Name" placeholder="Enter your name" [value]="\'John Doe\'"></fd-ui-input>',
    }),
};

export const WithError: Story = {
    args: {
        label: 'Email',
        placeholder: 'Enter email',
        error: 'Invalid email address',
        size: 'md',
    },
};

export const Required: Story = {
    args: {
        label: 'Username',
        placeholder: 'Required field',
        required: true,
        size: 'md',
    },
};

export const Readonly: Story = {
    render: () => ({
        template: '<fd-ui-input label="Status" [value]="\'Active\'" [readonly]="true"></fd-ui-input>',
    }),
};

export const FieldStates: Story = {
    render: () => ({
        template: `
            <div class="fd-stack fd-gap-lg">
                <fd-ui-input label="Name" value="Alex" />
                <fd-ui-input label="Email" type="email" value="alex@example.test" [readonly]="true" />
                <fd-ui-input label="Account" value="Personal" [disabled]="true" />
                <fd-ui-input label="Reference" [disabled]="true" />
            </div>
        `,
    }),
};

export const Password: Story = {
    args: {
        label: 'Password',
        placeholder: 'Enter password',
        type: 'password',
        size: 'md',
    },
};

export const Number: Story = {
    args: {
        label: 'Calories',
        placeholder: '0',
        type: 'number',
        step: 1,
        size: 'md',
    },
};

export const WithPrefixIcon: Story = {
    args: {
        label: 'Search',
        placeholder: 'Search products...',
        prefixIcon: 'search',
        size: 'md',
    },
};

export const WithSuffixButton: Story = {
    args: {
        label: 'Password',
        placeholder: 'Enter password',
        type: 'password',
        suffixButtonIcon: 'visibility',
        suffixButtonAriaLabel: 'Toggle password visibility',
        size: 'md',
    },
};

export const WithProjectedSuffixAction: Story = {
    decorators: [moduleMetadata({ imports: [FdUiButtonComponent] })],
    render: () => ({
        props: { searchValue: 'Yogurt', scans: 0 },
        template: `
            <fd-ui-input label="Search" prefixIcon="search" [value]="searchValue" (valueChange)="searchValue = $event"
                suffixButtonIcon="close" suffixButtonAriaLabel="Clear search" (suffixButtonClicked)="searchValue = ''">
                <fd-ui-button fdInputSuffix icon="qr_code_scanner" fill="text" variant="secondary"
                    ariaLabel="Scan barcode" (click)="scans = scans + 1" />
            </fd-ui-input>
            <p>Scanner activations: {{ scans }}</p>
        `,
    }),
};

export const Small: Story = {
    args: { label: 'Small Input', placeholder: 'Small', size: 'sm' },
};

export const Large: Story = {
    args: { label: 'Large Input', placeholder: 'Large', size: 'lg' },
};

export const WithMaxLength: Story = {
    args: {
        label: 'Short text',
        placeholder: 'Max 20 chars',
        maxLength: 20,
        size: 'md',
    },
};

export const WithFillColor: Story = {
    args: {
        label: 'Highlighted',
        placeholder: 'Custom background',
        fillColor: '#f0f7ff',
        size: 'md',
    },
};

export const AllSizes: Story = {
    render: () => ({
        template: `
            <div style="display: flex; flex-direction: column; gap: var(--fd-space-md); max-width: 400px;">
                <fd-ui-input label="Small" placeholder="sm" size="sm"></fd-ui-input>
                <fd-ui-input label="Medium" placeholder="md" size="md"></fd-ui-input>
                <fd-ui-input label="Large" placeholder="lg" size="lg"></fd-ui-input>
            </div>
        `,
    }),
};

export const Measurement: Story = {
    args: {
        label: 'Weight',
        type: 'text',
        inputMode: 'decimal',
        value: '78,2',
        suffixText: 'kg',
        required: true,
        showRequiredIndicator: false,
        selectOnFocus: true,
    },
};

export const MeasurementTarget: Story = {
    args: {
        label: 'Target weight',
        floatLabel: 'always',
        type: 'number',
        localizedNumber: true,
        prefixIcon: 'monitor_weight',
        prefixIconColor: 'var(--fd-color-teal-500)',
        placeholder: '—',
        suffixText: 'kg',
    },
};

const MIN_NORMALIZED_HOURS = 1;
const MAX_NORMALIZED_HOURS = 23;

export const NormalizedWholeHours: Story = {
    args: {
        label: 'Fasting hours (1–23)',
        type: 'number',
        value: MIN_NORMALIZED_HOURS,
        step: 1,
        numberNormalizer: value =>
            Math.max(MIN_NORMALIZED_HOURS, Math.min(MAX_NORMALIZED_HOURS, Math.trunc(value ?? MIN_NORMALIZED_HOURS))),
    },
};
