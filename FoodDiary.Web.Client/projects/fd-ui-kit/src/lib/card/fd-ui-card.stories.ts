import type { Meta, StoryObj } from '@storybook/angular-vite';
import { moduleMetadata } from '@storybook/angular-vite';

import { FdUiButtonComponent } from '../button/fd-ui-button';
import { FdUiCardComponent } from './fd-ui-card';
import { FdUiCardActionsDirective } from './fd-ui-card-actions.directive';
import { FdUiCardFooterDirective } from './fd-ui-card-footer.directive';
import { FdUiCardHeaderDirective } from './fd-ui-card-header.directive';
import { FdUiCardHeadingComponent } from './fd-ui-card-heading';

const meta: Meta<FdUiCardComponent> = {
    title: 'Components/Card',
    component: FdUiCardComponent,
    tags: ['autodocs'],
    decorators: [
        moduleMetadata({
            imports: [
                FdUiButtonComponent,
                FdUiCardActionsDirective,
                FdUiCardFooterDirective,
                FdUiCardHeaderDirective,
                FdUiCardHeadingComponent,
            ],
        }),
    ],
    argTypes: {
        title: { control: 'text' },
        meta: { control: 'text' },
        subtle: { control: 'boolean' },
        appearance: {
            control: 'select',
            options: ['default', 'product', 'recipe', 'info', 'general', 'entry'],
        },
    },
    render: args => ({
        props: args,
        template: `
            <fd-ui-card [title]="title" [meta]="meta" [subtle]="subtle" [appearance]="appearance">
                <p style="margin: 0; color: #666;">Card content goes here. This is a flexible container for any content.</p>
            </fd-ui-card>
        `,
    }),
};

export default meta;
type Story = StoryObj<FdUiCardComponent>;

export const Default: Story = {
    args: {
        title: 'Daily Summary',
        meta: 'Today',
        appearance: 'default',
    },
};

export const Product: Story = {
    args: {
        title: 'Chicken Breast',
        meta: '165 kcal / 100g',
        appearance: 'product',
    },
};

export const Recipe: Story = {
    args: {
        title: 'Greek Salad',
        meta: '4 ingredients',
        appearance: 'recipe',
    },
};

export const Info: Story = {
    args: {
        title: 'Nutrition Tip',
        appearance: 'info',
    },
};

export const Entry: Story = {
    args: {
        title: 'Weight Entry',
        meta: '75.5 kg',
        appearance: 'entry',
    },
};

export const Subtle: Story = {
    args: {
        title: 'Subtle Card',
        meta: 'Less prominent',
        subtle: true,
    },
};

export const WithoutTitle: Story = {
    render: () => ({
        template: `
            <fd-ui-card>
                <p style="margin: 0;">A card without a title, just content.</p>
            </fd-ui-card>
        `,
    }),
};

export const WithActions: Story = {
    render: () => ({
        template: `
            <fd-ui-card title="Meal Log" meta="March 29">
                <ng-container fdUiCardActions>
                    <fd-ui-button variant="ghost" size="xs" icon="more_vert" ariaLabel="More options"></fd-ui-button>
                </ng-container>
                <p style="margin: 0; color: #666;">Breakfast: 450 kcal</p>
            </fd-ui-card>
        `,
    }),
};

export const HeadingWithHelp: Story = {
    render: () => ({
        template: `
            <fd-ui-card>
                <header fdUiCardHeader="actions" class="fd-gap-card-section">
                    <fd-ui-card-heading
                        title="Hydration"
                        [headingLevel]="2"
                        iconName="water_drop"
                        iconTone="info"
                        description="Today"
                        helpText="Water recorded since midnight."
                    />
                    <fd-ui-button variant="secondary" fill="text" size="xs" icon="history">History</fd-ui-button>
                </header>
                <span>750 ml</span>
            </fd-ui-card>
        `,
    }),
};

export const CardActions: Story = {
    render: () => ({
        template: `
            <div class="fd-stack fd-gap-page-card">
                <fd-ui-card title="Water">
                    <div fdUiCardFooter="equal" role="group" aria-label="Water portions">
                        <fd-ui-button cardAction="primary" fullWidth icon="add" iconSize="sm">250 ml</fd-ui-button>
                        <fd-ui-button cardAction="secondary" fullWidth>Custom</fd-ui-button>
                    </div>
                </fd-ui-card>
                <fd-ui-card title="Measurements">
                    <footer fdUiCardFooter="status" fdUiCardDivider>
                        <span>Today</span>
                        <fd-ui-button cardAction="tinted" icon="edit" iconSize="sm">Edit</fd-ui-button>
                    </footer>
                </fd-ui-card>
                <fd-ui-card title="First entry">
                    <footer fdUiCardFooter="end">
                        <fd-ui-button cardAction="outline" icon="add" iconSize="sm">Add measurement</fd-ui-button>
                    </footer>
                </fd-ui-card>
            </div>
        `,
    }),
};

export const AllAppearances: Story = {
    render: () => ({
        template: `
            <div class="fd-grid fd-gap-page-card" style="grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));">
                <fd-ui-card title="Default" appearance="default"><p style="margin:0;color:#666">Default appearance</p></fd-ui-card>
                <fd-ui-card title="Product" appearance="product"><p style="margin:0;color:#666">Product appearance</p></fd-ui-card>
                <fd-ui-card title="Recipe" appearance="recipe"><p style="margin:0;color:#666">Recipe appearance</p></fd-ui-card>
                <fd-ui-card title="Info" appearance="info"><p style="margin:0;color:#666">Info appearance</p></fd-ui-card>
                <fd-ui-card title="General" appearance="general"><p style="margin:0;color:#666">General appearance</p></fd-ui-card>
                <fd-ui-card title="Entry" appearance="entry"><p style="margin:0;color:#666">Entry appearance</p></fd-ui-card>
            </div>
        `,
    }),
};
