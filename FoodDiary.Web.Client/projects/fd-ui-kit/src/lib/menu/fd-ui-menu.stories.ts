import { provideRouter, withDisabledInitialNavigation } from '@angular/router';
import type { Meta, StoryObj } from '@storybook/angular-vite';
import { applicationConfig, moduleMetadata } from '@storybook/angular-vite';

import { FdUiButtonComponent } from '../button/fd-ui-button';
import { FdUiIconComponent } from '../icon/fd-ui-icon';
import { FdUiInputComponent } from '../input/fd-ui-input';
import { FdUiFocusWhenDirective } from '../interaction/fd-ui-focus-when.directive';
import { FdUiMenuComponent } from './fd-ui-menu';
import { FdUiMenuDividerComponent } from './fd-ui-menu-divider';
import { FdUiMenuItemComponent } from './fd-ui-menu-item';
import { FdUiMenuTriggerDirective } from './fd-ui-menu-trigger.directive';

const meta: Meta<FdUiMenuComponent> = {
    title: 'Components/Menu',
    component: FdUiMenuComponent,
    tags: ['autodocs'],
    decorators: [
        applicationConfig({ providers: [provideRouter([], withDisabledInitialNavigation())] }),
        moduleMetadata({
            imports: [
                FdUiMenuItemComponent,
                FdUiMenuDividerComponent,
                FdUiMenuTriggerDirective,
                FdUiButtonComponent,
                FdUiIconComponent,
                FdUiInputComponent,
                FdUiFocusWhenDirective,
            ],
        }),
    ],
};

export default meta;
type Story = StoryObj<FdUiMenuComponent>;

export const Default: Story = {
    render: () => ({
        template: `
            <fd-ui-button variant="secondary" fill="outline" icon="more_vert" [fdUiMenuTrigger]="menu" ariaLabel="Open menu">Options</fd-ui-button>
            <fd-ui-menu #menu>
                <fd-ui-menu-item>Edit</fd-ui-menu-item>
                <fd-ui-menu-item>Duplicate</fd-ui-menu-item>
                <fd-ui-menu-divider></fd-ui-menu-divider>
                <fd-ui-menu-item variant="danger">Delete</fd-ui-menu-item>
            </fd-ui-menu>
        `,
    }),
};

export const WithIcons: Story = {
    render: () => ({
        template: `
            <fd-ui-button variant="ghost" icon="more_horiz" [fdUiMenuTrigger]="menu" ariaLabel="Actions"></fd-ui-button>
            <fd-ui-menu #menu>
                <fd-ui-menu-item><fd-ui-icon name="edit" /> Edit</fd-ui-menu-item>
                <fd-ui-menu-item><fd-ui-icon name="content_copy" /> Duplicate</fd-ui-menu-item>
                <fd-ui-menu-item><fd-ui-icon name="share" /> Share</fd-ui-menu-item>
                <fd-ui-menu-divider></fd-ui-menu-divider>
                <fd-ui-menu-item variant="danger"><fd-ui-icon name="delete" /> Delete</fd-ui-menu-item>
            </fd-ui-menu>
        `,
    }),
};

export const WithSearch: Story = {
    render: () => ({
        template: `
            <fd-ui-button variant="secondary" [fdUiMenuTrigger]="menu">Search options</fd-ui-button>
            <fd-ui-menu #menu="fdUiMenu">
                <fd-ui-input ariaLabel="Search options" placeholder="Search" [fdUiFocusWhen]="true" />
            </fd-ui-menu>
        `,
    }),
};

export const DisabledItem: Story = {
    render: () => ({
        template: `
            <fd-ui-button variant="secondary" [fdUiMenuTrigger]="menu">Actions</fd-ui-button>
            <fd-ui-menu #menu>
                <fd-ui-menu-item>Available action</fd-ui-menu-item>
                <fd-ui-menu-item [disabled]="true">Disabled action</fd-ui-menu-item>
                <fd-ui-menu-item>Another action</fd-ui-menu-item>
            </fd-ui-menu>
        `,
    }),
};
