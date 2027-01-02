import type { Meta, StoryObj } from '@storybook/angular-vite';

import { FdUiButtonComponent } from './fd-ui-button';

const meta: Meta<FdUiButtonComponent> = {
    title: 'Components/Button',
    component: FdUiButtonComponent,
    tags: ['autodocs'],
    args: { ariaExpanded: null },
    argTypes: {
        variant: {
            control: 'select',
            options: ['primary', 'secondary', 'danger', 'info', 'ghost', 'outline'],
            description: 'Visual style variant',
        },
        fill: {
            control: 'select',
            options: ['solid', 'outline', 'text', 'ghost'],
            description: 'Fill style of the button',
        },
        size: {
            control: 'select',
            options: ['xs', 'sm', 'md', 'lg'],
            description:
                'Requested size: sm 32px, md 40px, lg 48px. Coarse pointers retain at least 44px; toolbar actions use 38px on desktop.',
        },
        type: {
            control: 'select',
            options: ['button', 'submit', 'reset'],
        },
        icon: {
            control: 'text',
            description: 'Material Icon name',
        },
        iconSize: {
            control: 'select',
            options: ['xs', 'sm', 'md', 'lg', 'xl'],
        },
        disabled: { control: 'boolean' },
        fullWidth: { control: 'boolean' },
        stretchContent: { control: 'boolean', description: 'Stretch a rich projected label across the button content area' },
        ariaLabel: { control: 'text' },
        ariaExpanded: { control: 'boolean', description: 'Expanded state for disclosure controls' },
    },
    render: args => ({
        props: args,
        template: `<fd-ui-button
            [variant]="variant"
            [fill]="fill"
            [size]="size"
            [icon]="icon"
            [iconSize]="iconSize"
            [disabled]="disabled"
            [fullWidth]="fullWidth"
            [stretchContent]="stretchContent"
            [ariaLabel]="ariaLabel"
            [ariaExpanded]="ariaExpanded"
            [type]="type">Button</fd-ui-button>`,
    }),
};

export default meta;
type Story = StoryObj<FdUiButtonComponent>;

export const ContentFeedback: Story = {
    render: () => ({
        template: `<div class="fd-row fd-gap-actions">
            <fd-ui-button variant="secondary" appearance="compact-action" contentFeedback icon="add">Manual</fd-ui-button>
            <fd-ui-button variant="secondary" fill="text" contentFeedback icon="history">History</fd-ui-button>
        </div>`,
    }),
};

export const InlineAndPhotoActions: Story = {
    render: () => ({
        template: `
            <div class="fd-row fd-wrap fd-align-center fd-gap-card-group">
                <fd-ui-button appearance="inline-action" variant="secondary" fill="text" icon="schedule">Meal details</fd-ui-button>
                <fd-ui-button appearance="remove-icon" variant="danger" fill="text" icon="delete" ariaLabel="Remove item" />
                <fd-ui-button appearance="ai-capture" variant="secondary" icon="photo_camera" ariaLabel="Take photo" />
                <fd-ui-button appearance="ai-capture" variant="secondary" icon="mic" [ariaPressed]="true" ariaLabel="Recording" />
                <fd-ui-button appearance="thumbnail" fill="text" ariaLabel="Enlarge photo">
                    <span class="fd-ui-caption">Photo preview</span>
                </fd-ui-button>
                <fd-ui-button appearance="dashed" variant="secondary" icon="add">Add item</fd-ui-button>
            </div>`,
    }),
};

export const TextActions: Story = {
    render: () => ({
        template: `<div class="fd-grid fd-gap-card-item">
            <div class="fd-row fd-gap-card-item">
                <fd-ui-button appearance="tinted" fill="text" size="sm">Connect</fd-ui-button>
                <fd-ui-button appearance="tinted" variant="ghost" icon="add">New list</fd-ui-button>
            </div>
            <fd-ui-button appearance="action-row" fill="text" fullWidth stretchContent>
                <span class="fd-row fd-justify-between fd-gap-card-item"><strong>Active sessions</strong><span>2</span></span>
            </fd-ui-button>
            <div class="fd-row fd-gap-card-inline">
                <fd-ui-button appearance="toggle-icon" variant="secondary" size="sm" fill="text" icon="grid_view"
                    ariaLabel="Grid" [ariaPressed]="true" />
                <fd-ui-button appearance="toggle-icon" variant="secondary" size="sm" fill="text" icon="format_list_bulleted"
                    ariaLabel="List" [ariaPressed]="false" />
            </div>
        </div>`,
    }),
};

export const CompactActions: Story = {
    render: () => ({
        template: `<div class="fd-grid fd-gap-card-item" style="grid-template-columns: 1fr 1fr; --fd-button-height: var(--fd-size-control-compact);">
            <fd-ui-button appearance="compact-action" fullWidth icon="add">250 ml</fd-ui-button>
            <fd-ui-button variant="secondary" fill="outline" appearance="compact-action" fullWidth>Custom</fd-ui-button>
        </div>`,
    }),
};

export const RichActionRow: Story = {
    render: () => ({
        template: `<fd-ui-button variant="secondary" fill="outline" [fullWidth]="true" [stretchContent]="true">
            <span class="fd-grid fd-gap-card-inline" style="padding-block: var(--fd-space-card-section-gap); text-align: start;">
                <span class="fd-row fd-justify-between fd-gap-card-section"><strong>Cottage cheese</strong><strong>18 g</strong></span>
                <span class="fd-ui-caption">Breakfast · 08:30</span>
            </span>
        </fd-ui-button>`,
    }),
};

export const Primary: Story = {
    args: {
        variant: 'primary',
        fill: 'solid',
        size: 'md',
    },
};

export const Secondary: Story = {
    args: {
        variant: 'secondary',
        fill: 'solid',
        size: 'md',
    },
};

export const Danger: Story = {
    args: {
        variant: 'danger',
        fill: 'solid',
        size: 'md',
    },
};

export const Info: Story = {
    args: {
        variant: 'info',
        fill: 'solid',
        size: 'md',
    },
};

export const Ghost: Story = {
    args: {
        variant: 'ghost',
        size: 'md',
    },
};

export const Outline: Story = {
    args: {
        variant: 'outline',
        size: 'md',
    },
};

export const ResponsiveSizes: Story = {
    render: () => ({
        template: `<div class="fd-row fd-wrap fd-gap-actions">
            <fd-ui-button size="sm" variant="secondary" fill="outline">Small</fd-ui-button>
            <fd-ui-button>Standard action</fd-ui-button>
            <fd-ui-button size="lg">Prominent action</fd-ui-button>
            <fd-ui-button appearance="toolbar" variant="secondary" fill="outline" icon="add" ariaLabel="Add item" />
        </div>`,
    }),
};

export const WithIcon: Story = {
    args: {
        variant: 'primary',
        fill: 'solid',
        size: 'md',
        icon: 'add',
    },
};

export const IconOnly: Story = {
    args: {
        variant: 'primary',
        fill: 'solid',
        size: 'md',
        icon: 'edit',
        ariaLabel: 'Edit',
    },
    render: args => ({
        props: args,
        template: `<fd-ui-button
            [variant]="variant"
            [fill]="fill"
            [size]="size"
            [icon]="icon"
            [ariaLabel]="ariaLabel"
            [type]="type"></fd-ui-button>`,
    }),
};

export const Small: Story = {
    args: { variant: 'primary', fill: 'solid', size: 'sm' },
};

export const Large: Story = {
    args: { variant: 'primary', fill: 'solid', size: 'lg' },
};

export const ExtraSmall: Story = {
    args: { variant: 'primary', fill: 'solid', size: 'xs' },
};

export const FullWidth: Story = {
    args: {
        variant: 'primary',
        fill: 'solid',
        size: 'md',
        fullWidth: true,
    },
};

export const Disabled: Story = {
    args: {
        variant: 'primary',
        fill: 'solid',
        size: 'md',
        disabled: true,
    },
};

export const AllVariants: Story = {
    render: () => ({
        template: `
            <div class="fd-row fd-wrap fd-gap-actions">
                <fd-ui-button variant="primary" fill="solid">Primary</fd-ui-button>
                <fd-ui-button variant="secondary" fill="solid">Secondary</fd-ui-button>
                <fd-ui-button variant="danger" fill="solid">Danger</fd-ui-button>
                <fd-ui-button variant="info" fill="solid">Info</fd-ui-button>
                <fd-ui-button variant="ghost">Ghost</fd-ui-button>
                <fd-ui-button variant="outline">Outline</fd-ui-button>
            </div>
        `,
    }),
};

export const AllSizes: Story = {
    render: () => ({
        template: `
            <div class="fd-row fd-wrap fd-gap-actions">
                <fd-ui-button variant="primary" size="xs">XS</fd-ui-button>
                <fd-ui-button variant="primary" size="sm">SM</fd-ui-button>
                <fd-ui-button variant="primary" size="md">MD</fd-ui-button>
                <fd-ui-button variant="primary" size="lg">LG</fd-ui-button>
            </div>
        `,
    }),
};

export const AllFills: Story = {
    render: () => ({
        template: `
            <div class="fd-row fd-wrap fd-gap-actions">
                <fd-ui-button variant="primary" fill="solid">Solid</fd-ui-button>
                <fd-ui-button variant="primary" fill="outline">Outline</fd-ui-button>
                <fd-ui-button variant="primary" fill="text">Text</fd-ui-button>
                <fd-ui-button variant="primary" fill="ghost">Ghost</fd-ui-button>
            </div>
        `,
    }),
};

export const MutedRowActions: Story = {
    render: () => ({
        template: `<fd-ui-button appearance="muted-icon" variant="secondary" fill="text" icon="edit" ariaLabel="Edit measurement" />
            <fd-ui-button appearance="muted-icon" variant="danger" fill="text" icon="delete" ariaLabel="Delete measurement" />`,
    }),
};

export const CompactTextActions: Story = {
    parameters: {
        docs: {
            description: {
                story: 'Below 768px primary and secondary actions have 32px and 28px surfaces. Both keep a 44px touch target.',
            },
        },
    },
    render: () => ({
        template: `
            <div class="fd-row fd-gap-actions" style="--fd-button-font-size: var(--fd-text-caption-size);">
                <fd-ui-button variant="primary" appearance="compact-action">Set up diary</fd-ui-button>
                <fd-ui-button variant="secondary" appearance="compact-action" icon="add">Manually</fd-ui-button>
                <fd-ui-button variant="secondary" fill="text" size="sm" icon="history" ariaLabel="Recognition history" />
            </div>
        `,
    }),
};

export const ActiveFilterChips: Story = {
    render: () => ({
        template: `
            <div class="fd-row fd-wrap fd-gap-card-inline">
                <fd-ui-button appearance="filter-chip" variant="secondary" fill="outline" size="xs" icon="close" iconSize="xs" ariaLabel="Remove filter: Breakfast">Breakfast</fd-ui-button>
                <fd-ui-button appearance="filter-chip" variant="secondary" fill="outline" size="xs" icon="close" iconSize="xs" ariaLabel="Remove filter: Calories from 50">Calories from: 50</fd-ui-button>
            </div>
        `,
    }),
};
