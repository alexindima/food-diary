import type { Meta, StoryObj } from '@storybook/angular-vite';
import { moduleMetadata } from '@storybook/angular-vite';

import { FdUiButtonComponent } from '../button/fd-ui-button';
import { FdUiCardComponent } from '../card/fd-ui-card';
import { FdUiEmptyStateComponent } from './fd-ui-empty-state';

const meta: Meta<FdUiEmptyStateComponent> = {
    title: 'Components/EmptyState',
    component: FdUiEmptyStateComponent,
    tags: ['autodocs'],
    argTypes: {
        appearance: {
            control: 'select',
            options: ['default', 'compact', 'card'],
        },
        title: { control: 'text' },
        message: { control: 'text' },
        icon: { control: 'text' },
        inlineAction: { control: 'boolean' },
        caption: { control: 'boolean' },
    },
};

export default meta;
type Story = StoryObj<FdUiEmptyStateComponent>;

export const Default: Story = {
    args: {
        title: 'Nothing here yet',
        message: 'Start by adding your first item to replace this placeholder.',
        icon: 'inventory_2',
        appearance: 'default',
    },
};

export const Compact: Story = {
    args: {
        title: 'No connected devices',
        message: 'This account does not have active web push subscriptions yet.',
        icon: 'devices',
        appearance: 'compact',
    },
};

export const WithoutIcon: Story = {
    args: {
        title: 'No measurements in this period',
        message: 'Choose another period to see your measurements.',
        icon: null,
    },
};

export const FirstMeasurement: Story = {
    decorators: [moduleMetadata({ imports: [FdUiCardComponent, FdUiButtonComponent] })],
    parameters: { controls: { exclude: ['appearance', 'icon'] } },
    args: {
        title: 'First measurement',
        message: 'Record your weight to follow changes over time.',
        inlineAction: true,
        caption: false,
    },
    render: args => ({
        props: args,
        template: `
            <fd-ui-card title="Weight trend" style="container-type: inline-size">
                <fd-ui-empty-state appearance="card" [title]="title" [message]="message" [inlineAction]="inlineAction" [caption]="caption">
                    <img fdUiEmptyIllustration alt="" src="images/weight-history/scale.svg" style="width: var(--fd-size-icon-empty)" />
                    <fd-ui-button fdUiEmptyAction cardAction="outline" icon="add" iconSize="sm">Add measurement</fd-ui-button>
                </fd-ui-empty-state>
            </fd-ui-card>
        `,
    }),
};
