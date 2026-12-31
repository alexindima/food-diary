import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../../src/testing/required-item';
import { FdUiSidebarComponent } from './fd-ui-sidebar';
import type {
    FdUiSidebarActionRequest,
    FdUiSidebarRouteRequest,
    FdUiSidebarSection,
    FdUiSidebarSectionRequest,
} from './fd-ui-sidebar.models';
import { FdUiSidebarItemComponent } from './fd-ui-sidebar-item';
import { FdUiSidebarSectionComponent } from './fd-ui-sidebar-section';

@Component({
    selector: 'fd-ui-sidebar-test-host',
    imports: [FdUiSidebarComponent],
    template: `
        <fd-ui-sidebar
            brandTitle="FoodDiary"
            brandSubtitle="Admin"
            logoText="FD"
            [logoMaskUrl]="logoMaskUrl()"
            notificationAriaLabel="Notifications"
            notificationHint="Open notifications"
            [notificationBadge]="2"
            [pendingRoute]="pendingRoute"
            [sections]="sections"
            [bottomSections]="bottomSections"
            [collapsed]="collapsed()"
            [collapseAriaLabel]="collapsed() ? 'Expand navigation' : 'Collapse navigation'"
            (notificationClick)="notificationClicks = notificationClicks + 1"
            (routeSelected)="onRouteSelected($event)"
            (actionSelected)="onActionSelected($event)"
            (sectionToggled)="onSectionToggled($event)"
            (collapsedToggle)="collapseToggleCount = collapseToggleCount + 1"
        >
            <div fdUiSidebarFooter class="test-sidebar-footer">Footer slot</div>
        </fd-ui-sidebar>
    `,
    changeDetection: ChangeDetectionStrategy.OnPush,
})
class FdUiSidebarTestHostComponent {
    public readonly collapsed = signal(false);
    public readonly logoMaskUrl = signal<string | undefined>(undefined);
    public collapseToggleCount = 0;
    public pendingRoute = '/reports';
    public notificationClicks = 0;
    public selectedRouteIds: string[] = [];
    public selectedActionIds: string[] = [];
    public toggledSectionIds: string[] = [];

    public sections: FdUiSidebarSection[] = [
        {
            id: 'primary',
            items: [
                { id: 'dashboard', icon: 'dashboard', label: 'Dashboard', route: '/', exact: true },
                { id: 'admin', icon: 'admin_panel_settings', label: 'Admin panel', action: 'openAdminPanel', tone: 'danger' },
            ],
        },
        {
            id: 'food',
            title: 'Food',
            collapsible: true,
            expanded: true,
            secondary: true,
            items: [{ id: 'meals', icon: 'restaurant_menu', label: 'Meals', route: '/meals' }],
        },
    ];

    public bottomSections: FdUiSidebarSection[] = [
        {
            id: 'bottom',
            secondary: true,
            items: [
                { id: 'reports', icon: 'bar_chart', label: 'Reports', route: '/reports' },
                { id: 'goals', icon: 'flag', label: 'Goals', route: '/goals' },
            ],
        },
    ];

    public onRouteSelected(event: FdUiSidebarRouteRequest): void {
        this.selectedRouteIds.push(event.item.id);
    }

    public onActionSelected(event: FdUiSidebarActionRequest): void {
        this.selectedActionIds.push(event.item.id);
    }

    public onSectionToggled(event: FdUiSidebarSectionRequest): void {
        this.toggledSectionIds.push(event.section.id);
    }
}

const COLLAPSED_ITEM_COUNT = 5;

function setup(): ComponentFixture<FdUiSidebarTestHostComponent> {
    TestBed.configureTestingModule({
        imports: [FdUiSidebarTestHostComponent],
        providers: [provideRouter([])],
    });

    const fixture = TestBed.createComponent(FdUiSidebarTestHostComponent);
    fixture.detectChanges();

    return fixture;
}

function host(fixture: ComponentFixture<FdUiSidebarTestHostComponent>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
}

function brandButtons(fixture: ComponentFixture<FdUiSidebarTestHostComponent>): NodeListOf<HTMLButtonElement> {
    return host(fixture).querySelectorAll<HTMLButtonElement>('fd-ui-sidebar-brand button');
}

describe('FdUiSidebarComponent', () => {
    it('should render brand text and notification state', () => {
        const fixture = setup();
        const nativeEl = host(fixture);

        expect(nativeEl.querySelector('.fd-ui-sidebar__brand-title')?.textContent).toContain('FoodDiary');
        expect(nativeEl.querySelector('.fd-ui-sidebar__brand-subtitle')?.textContent).toContain('Admin');
        expect(nativeEl.querySelector('.fd-ui-sidebar__brand-notifications-dot')).toBeTruthy();
    });

    it('should render bottom sections with the bottom placement class', () => {
        const fixture = setup();
        const nativeEl = host(fixture);
        const bottomSlot = nativeEl.querySelector<HTMLElement>('.fd-ui-sidebar__section-slot--bottom');

        expect(bottomSlot).toBeTruthy();
        expect(bottomSlot?.textContent).toContain('Reports');
        expect(bottomSlot?.textContent).toContain('Goals');
    });

    it.each([false, true])('keeps the projected footer outside the scrolling links when collapsed = %s', collapsed => {
        const fixture = setup();
        fixture.componentInstance.collapsed.set(collapsed);
        fixture.detectChanges();
        const nativeEl = host(fixture);
        const nav = nativeEl.querySelector('nav[aria-label="FoodDiary"]');
        const footer = nativeEl.querySelector('aside > .fd-ui-sidebar__footer');

        expect(nav).toBeInstanceOf(HTMLElement);
        expect(footer).toBeInstanceOf(HTMLElement);
        expect(nav?.nextElementSibling).toBe(footer);
        expect(nav?.querySelector('.fd-ui-sidebar__section-slot--bottom')).toBeInstanceOf(HTMLElement);
        expect(footer?.querySelector('.test-sidebar-footer')?.textContent).toContain('Footer slot');
    });

    it('should render every item as an accessible icon control when collapsed', () => {
        const fixture = setup();
        fixture.componentInstance.collapsed.set(true);
        requiredItem(fixture.componentInstance.sections, 1).expanded = false;
        fixture.detectChanges();
        const nativeEl = host(fixture);
        const controls = nativeEl.querySelectorAll<HTMLElement>('.fd-ui-sidebar__link--collapsed');

        expect(nativeEl.querySelector('.fd-ui-sidebar--collapsed')).toBeTruthy();
        expect(controls).toHaveLength(COLLAPSED_ITEM_COUNT);
        expect(Array.from(controls).map(control => control.getAttribute('aria-label'))).toEqual([
            'Dashboard',
            'Admin panel',
            'Meals',
            'Reports',
            'Goals',
        ]);
        expect(nativeEl.querySelector('.fd-ui-sidebar__section-header')).toBeNull();
    });

    it('should emit route, action, and section toggle events', () => {
        const fixture = setup();
        const reportsItem = requiredItem(fixture.componentInstance['bottomSections'], 0).items[0];
        const adminItem = requiredItem(fixture.componentInstance['sections'], 0).items[1];
        const foodSection = fixture.componentInstance['sections'][1];
        const sidebarItems = fixture.debugElement.queryAll(By.directive(FdUiSidebarItemComponent));
        const sidebarSections = fixture.debugElement.queryAll(By.directive(FdUiSidebarSectionComponent));

        requiredItem(sidebarItems, 0).triggerEventHandler('routeSelected', reportsItem);
        requiredItem(sidebarItems, 1).triggerEventHandler('actionSelected', adminItem);
        requiredItem(sidebarSections, 1).triggerEventHandler('sectionToggled', { section: foodSection });

        expect(fixture.componentInstance['selectedRouteIds']).toContain('reports');
        expect(fixture.componentInstance['selectedActionIds']).toContain('admin');
        expect(fixture.componentInstance['toggledSectionIds']).toContain('food');
    });
});

describe('FdUiSidebarComponent brand and item metadata', () => {
    it('keeps notifications independent of the navigation toggle when collapsed', () => {
        const fixture = setup();
        fixture.componentInstance.collapsed.set(true);
        fixture.detectChanges();
        const notifications = requiredItem(brandButtons(fixture), 0);

        expect(notifications.getAttribute('aria-label')).toBe('Notifications');
        notifications.click();

        expect(fixture.componentInstance.notificationClicks).toBe(1);
        expect(fixture.componentInstance.collapseToggleCount).toBe(0);
    });

    it('keeps the same navigation toggle after notifications in the brand header when collapsing', () => {
        const fixture = setup();
        const buttons = brandButtons(fixture);

        expect(buttons).toHaveLength(2);
        expect(requiredItem(buttons, 0).getAttribute('aria-label')).toBe('Notifications');
        const toggle = requiredItem(buttons, 1);
        expect(toggle.getAttribute('aria-label')).toBe('Collapse navigation');
        expect(toggle.getAttribute('aria-expanded')).toBe('true');

        toggle.click();
        expect(fixture.componentInstance.collapseToggleCount).toBe(1);
        expect(fixture.componentInstance.notificationClicks).toBe(0);

        fixture.componentInstance.collapsed.set(true);
        fixture.detectChanges();
        expect(requiredItem(brandButtons(fixture), 1)).toBe(toggle);
        expect(toggle.getAttribute('aria-label')).toBe('Expand navigation');
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
    });

    it('uses a configured decorative logo mask and falls back to the brand text when cleared', () => {
        const fixture = setup();
        const root = host(fixture);
        expect(root.querySelector('.fd-ui-sidebar__logo-text')?.textContent.trim()).toBe('FD');

        fixture.componentInstance.logoMaskUrl.set('/brand-mark.svg');
        fixture.detectChanges();
        const mark = root.querySelector<HTMLElement>('.fd-ui-sidebar__logo-mark');
        expect(mark?.style.getPropertyValue('--fd-ui-sidebar-logo-mask-url')).toBe("url('/brand-mark.svg')");
        expect(mark?.getAttribute('aria-hidden')).toBe('true');
        expect(root.querySelector('.fd-ui-sidebar__logo-text')).toBeNull();
        expect(root.querySelector('nav')?.getAttribute('aria-label')).toBe('FoodDiary');

        fixture.componentInstance.logoMaskUrl.set('');
        fixture.detectChanges();
        expect(root.querySelector('.fd-ui-sidebar__logo-mark')).toBeNull();
        expect(root.querySelector('.fd-ui-sidebar__logo-text')?.textContent.trim()).toBe('FD');
    });

    it('renders only positive badges for branded routes and actions while preserving collapsed labels', () => {
        const fixture = setup();
        const pendingBadge = 3;
        fixture.componentInstance.sections = [
            {
                id: 'primary',
                items: [
                    { id: 'queue', icon: 'inbox', label: 'Queue', route: '/queue', tone: 'brand', badge: pendingBadge },
                    { id: 'admin', icon: 'admin_panel_settings', label: 'Admin panel', action: 'openAdminPanel', badge: 0 },
                ],
            },
        ];
        fixture.componentInstance.collapsed.set(true);
        fixture.detectChanges();
        const root = host(fixture);
        const queue = root.querySelector('a[aria-label="Queue"]');
        const admin = root.querySelector<HTMLButtonElement>('button[aria-label="Admin panel"]');

        expect(queue?.classList).toContain('fd-ui-sidebar__link--brand');
        expect(queue?.querySelector('.fd-ui-sidebar__badge--collapsed')?.textContent.trim()).toBe(String(pendingBadge));
        expect(admin?.querySelector('.fd-ui-sidebar__badge')).toBeNull();
        admin?.click();
        expect(fixture.componentInstance.selectedActionIds).toEqual(['admin']);
    });
});
