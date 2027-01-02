import type { Meta, StoryObj } from '@storybook/angular-vite';
import { moduleMetadata } from '@storybook/angular-vite';

import { FdUiButtonComponent } from '../button/fd-ui-button';
import { FdUiInputComponent } from '../input/fd-ui-input';
import { FdUiCardComponent } from './fd-ui-card';
import { FdUiCardActionsDirective } from './fd-ui-card-actions.directive';
import { FdUiCardFooterDirective } from './fd-ui-card-footer.directive';
import { FdUiCardHeaderDirective } from './fd-ui-card-header.directive';
import { FdUiCardHeadingComponent } from './fd-ui-card-heading';
import { FdUiCardContentDirective, FdUiCardSkeletonDirective } from './fd-ui-card-loading';
import { FdUiCardSurfaceDirective } from './fd-ui-card-surface.directive';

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
                FdUiCardSurfaceDirective,
                FdUiCardContentDirective,
                FdUiCardSkeletonDirective,
                FdUiInputComponent,
            ],
        }),
    ],
    args: {
        surface: 'default',
        layout: 'fill',
        density: 'default',
    },
    argTypes: {
        loading: { control: false },
        title: { control: 'text' },
        meta: { control: 'text' },
        subtle: { control: 'boolean' },
        surface: { control: 'select', options: ['default', 'widget'] },
        layout: { control: 'select', options: ['fill', 'stack', 'frame'] },
        density: { control: 'select', options: ['default', 'compact', 'relaxed', 'profile', 'flush'] },
        appearance: {
            control: 'select',
            options: ['default', 'product', 'recipe', 'info', 'general', 'entry'],
        },
    },
    render: args => ({
        props: args,
        template: `
            <fd-ui-card
                [title]="title"
                [meta]="meta"
                [subtle]="subtle"
                [appearance]="appearance"
                [surface]="surface"
                [layout]="layout"
                [density]="density"
            >
                <span>Card content goes here. This is a flexible container for any content.</span>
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

export const Densities: Story = {
    args: { layout: 'stack' },
    parameters: { controls: { include: ['surface', 'layout'] } },
    render: args => ({
        props: {
            ...args,
            densities: [
                { value: 'default', title: 'Default' },
                { value: 'compact', title: 'Compact' },
                { value: 'relaxed', title: 'Relaxed' },
            ] as const,
        },
        template: `
            <div class="fd-stack fd-gap-page-card">
                @for (option of densities; track option.value) {
                    <fd-ui-card [title]="option.title" [density]="option.value" [surface]="surface" [layout]="layout">
                        <strong>750 ml of water</strong>
                        <span>Daily goal of 2,000 ml</span>
                    </fd-ui-card>
                }
            </div>
        `,
    }),
};

export const WithSlots: Story = {
    args: { surface: 'widget', layout: 'stack' },
    parameters: { controls: { include: ['surface', 'layout', 'density'] } },
    render: args => ({
        props: { ...args, water: 750 },
        template: `
            <fd-ui-card [surface]="surface" [layout]="layout" [density]="density">
                <header fdUiCardSlot="header" fdUiCardHeader="actions">
                    <fd-ui-card-heading title="Hydration" [headingLevel]="2" iconName="water_drop" iconTone="info" />
                    <fd-ui-button variant="secondary" fill="text" size="xs" (click)="water = 750">Reset</fd-ui-button>
                </header>
                <strong aria-live="polite">{{ water }} ml</strong>
                <span>Daily goal of 2,000 ml</span>
                <footer fdUiCardSlot="footer" fdUiCardFooter="end" fdUiCardDivider>
                    <fd-ui-button cardAction="outline" icon="add" iconSize="sm" (click)="water = water + 250">
                        Add 250 ml
                    </fd-ui-button>
                </footer>
            </fd-ui-card>
        `,
    }),
};

// Let reviewers pause on a pending request and type a draft before refreshing.
export const Loading: Story = {
    parameters: {
        controls: { disable: true },
        docs: {
            description: {
                story: 'Start with the skeleton. Show the result, type a note, then refresh. The same note stays editable. A new day starts a new request and discards the previous view.',
            },
        },
    },
    render: () => ({
        props: { state: 'initial' },
        template: `
            <div class="fd-stack fd-gap-page-card">
                <div class="fd-row fd-wrap fd-gap-card-item" role="group" aria-label="Request">
                    <fd-ui-button size="sm" variant="secondary" [ariaPressed]="state === 'initial'" (click)="state = 'initial'">
                        New day
                    </fd-ui-button>
                    <fd-ui-button size="sm" variant="secondary" [ariaPressed]="state === 'idle'" (click)="state = 'idle'">
                        Show result
                    </fd-ui-button>
                    <fd-ui-button size="sm" variant="secondary" [ariaPressed]="state === 'refreshing'"
                        [disabled]="state === 'initial'" disabledReason="Show a result first" (click)="state = 'refreshing'">
                        Refresh
                    </fd-ui-button>
                </div>
                <fd-ui-card title="Hydration" [loading]="state" surface="widget" layout="stack" density="compact">
                    <ng-template fdUiCardSkeleton>
                        <span style="width: 45%; height: 1lh; background: var(--fd-bg-skeleton-shimmer); border-radius: var(--fd-radius-sm)"></span>
                        <span style="height: var(--fd-size-control-md); background: var(--fd-bg-skeleton-shimmer); border-radius: var(--fd-radius-md)"></span>
                    </ng-template>
                    <ng-template fdUiCardContent>
                        <span>750 of 2,000 ml</span>
                        <fd-ui-input label="Note" placeholder="Add a note" />
                    </ng-template>
                </fd-ui-card>
            </div>
        `,
    }),
};

export const NativeSurfaces: Story = {
    parameters: { controls: { disable: true } },
    render: () => ({
        template: `
            <div class="fd-stack fd-gap-page-card">
                <section fdUiCardSurface="widget">
                    <div class="fd-grid fd-gap-card-content" style="padding: var(--fd-space-card-padding-y) var(--fd-space-card-padding-x)">
                        <fd-ui-card-heading title="Today's meals" [headingLevel]="2" />
                        <span>Breakfast and lunch recorded</span>
                    </div>
                </section>
                <article fdUiCardSurface>
                    <div class="fd-grid fd-gap-card-content" style="padding: var(--fd-space-card-padding-y) var(--fd-space-card-padding-x)">
                        <fd-ui-card-heading title="Greek salad" [headingLevel]="2" />
                        <span>4 ingredients</span>
                    </div>
                </article>
            </div>
        `,
    }),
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
                <header fdUiCardSlot="header" fdUiCardHeader="actions" class="fd-gap-card-section">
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
