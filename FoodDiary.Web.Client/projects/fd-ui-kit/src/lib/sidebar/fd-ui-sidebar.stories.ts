import { provideRouter, withDisabledInitialNavigation } from '@angular/router';
import type { Meta, StoryObj } from '@storybook/angular-vite';
import { applicationConfig } from '@storybook/angular-vite';

import { FdUiSidebarComponent } from './fd-ui-sidebar';

type SidebarStoryArgs = FdUiSidebarComponent & { expandAriaLabel: string };

const meta: Meta<SidebarStoryArgs> = {
    title: 'Components/Sidebar',
    component: FdUiSidebarComponent,
    tags: ['autodocs'],
    parameters: { layout: 'fullscreen' },
    decorators: [
        applicationConfig({
            providers: [provideRouter([], withDisabledInitialNavigation())],
        }),
    ],
    args: {
        brandTitle: 'FoodDiary',
        brandSubtitle: 'Admin',
        logoText: 'FD',
        collapsed: false,
        collapseAriaLabel: 'Collapse sidebar',
        expandAriaLabel: 'Expand sidebar',
        pendingRoute: null,
        notificationBadge: 0,
        sections: [
            {
                id: 'primary',
                items: [
                    { id: 'dashboard', icon: 'dashboard', label: 'Dashboard', route: '/', exact: true },
                    { id: 'users', icon: 'group', label: 'Users', route: '/users' },
                    { id: 'billing', icon: 'payments', label: 'Billing', route: '/billing' },
                ],
            },
            {
                id: 'operations',
                title: 'Operations',
                expanded: true,
                collapsible: true,
                secondary: true,
                items: [
                    { id: 'mail-inbox', icon: 'inbox', label: 'Mail inbox', route: '/mail-inbox' },
                    { id: 'moderation', icon: 'gavel', label: 'Moderation', route: '/moderation' },
                ],
            },
        ],
        bottomSections: [
            {
                id: 'bottom',
                secondary: true,
                items: [
                    { id: 'reports', icon: 'bar_chart', label: 'Reports', route: '/reports' },
                    { id: 'goals', icon: 'flag', label: 'Goals', route: '/goals' },
                ],
            },
        ],
    },
    render: args => ({
        props: args,
        template: `
            <div
                [style.--sidebar-width]="collapsed ? 'var(--fd-layout-shell-sidebar-collapsed-width)' : 'var(--fd-layout-shell-sidebar-width)'"
                style="display: grid; grid-template-columns: var(--sidebar-width) minmax(0, 1fr); background: var(--fd-bg-page);"
            >
                <fd-ui-sidebar
                    [brandTitle]="brandTitle"
                    [brandSubtitle]="brandSubtitle"
                    [logoText]="logoText"
                    [logoMaskUrl]="logoMaskUrl"
                    [pendingRoute]="pendingRoute"
                    [notificationAriaLabel]="notificationAriaLabel"
                    [notificationHint]="notificationHint"
                    [notificationBadge]="notificationBadge"
                    [collapsed]="collapsed"
                    [collapseAriaLabel]="collapsed ? expandAriaLabel : collapseAriaLabel"
                    [sections]="sections"
                    [bottomSections]="bottomSections"
                    (collapsedToggle)="collapsed = !collapsed"
                    (notificationClick)="notificationBadge = 0"
                >
                    <div fdUiSidebarFooter [hidden]="collapsed" style="padding: var(--fd-space-xs) var(--fd-space-sm); color: var(--fd-color-text-muted);">
                        Footer slot
                    </div>
                </fd-ui-sidebar>
                <main style="padding: var(--fd-space-xl);">
                    <h2 class="fd-ui-page-title">Content area</h2>
                </main>
            </div>
        `,
    }),
};

export default meta;
type Story = StoryObj<SidebarStoryArgs>;

export const Default: Story = {};

export const Collapsed: Story = {
    args: {
        collapsed: true,
    },
};

export const WithNotification: Story = {
    args: {
        brandTitle: 'Food Diary',
        brandSubtitle: 'Пользователь',
        logoMaskUrl: '/images/header/logo-mask.svg',
        notificationAriaLabel: 'Уведомления',
        notificationHint: 'Уведомления',
        collapseAriaLabel: 'Свернуть навигацию',
        expandAriaLabel: 'Развернуть навигацию',
        notificationBadge: 4,
    },
};
