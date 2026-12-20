import { DOCUMENT, Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { Component } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NavigationEnd, provideRouter, Router } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { FdUiSelectComponent, FdUiSidebarComponent } from 'fd-ui-kit';
import { EMPTY, filter, firstValueFrom, type Observable, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { stubScrollIntoView } from '../../../../src/testing/dom-testing';
import { AppComponent } from './app';
import { AdminAuthService } from './features/admin-auth/contracts/admin-session';
import { AdminMailInboxService } from './features/admin-mail-inbox/api/admin-mail-inbox.service';
import type { AdminMailInboxUnreadCounts } from './features/admin-mail-inbox/models/admin-mail-inbox.data';
import { type AdminId, adminId } from './shared/models/semantics/admin-meaning';

const ADMIN_ROUTE_COUNT = 23;
const UNREAD_COUNT = 3;

@Component({ template: '<p>Section content</p>' })
class AdminSectionStubComponent {}

async function renderShellAsync(fixture: ComponentFixture<AppComponent>): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
}

async function createShellAsync(totalUnread: number | null = UNREAD_COUNT): Promise<ComponentFixture<AppComponent>> {
    stubScrollIntoView();
    await TestBed.configureTestingModule({
        imports: [AppComponent],
        providers: [
            provideRouter([
                { path: '', component: AdminSectionStubComponent },
                { path: 'users', component: AdminSectionStubComponent },
                { path: 'users/login-activity', component: AdminSectionStubComponent },
                { path: 'users-archive', component: AdminSectionStubComponent },
                { path: 'mail-inbox', component: AdminSectionStubComponent },
                { path: 'mail-dmarc', component: AdminSectionStubComponent },
                { path: 'outgoing-emails', component: AdminSectionStubComponent },
                { path: 'sign-in', component: AdminSectionStubComponent },
                { path: 'unauthorized', component: AdminSectionStubComponent },
            ]),
            provideLocationMocks(),
            provideTranslateService(),
            {
                provide: AdminAuthService,
                useValue: {
                    getUserId: (): AdminId<'user'> => adminId<'user'>('mail-admin'),
                    isAdmin: (): boolean => true,
                    sessionUnavailable: (): boolean => false,
                },
            },
            {
                provide: AdminMailInboxService,
                useValue: {
                    getUnreadSummary: (): Observable<AdminMailInboxUnreadCounts> =>
                        totalUnread === null ? EMPTY : of({ totalUnread, commonUnread: 0, byMailbox: {} }),
                },
            },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(AppComponent);
    await fixture.whenStable();
    return fixture;
}

describe('AppComponent', () => {
    let fixture: ComponentFixture<AppComponent>;

    beforeEach(async () => {
        fixture = await createShellAsync();
    });

    it('renders the dashboard heading and connects its skip navigation to the main content', () => {
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('h1')?.textContent).toContain('ADMIN_NAV.DASHBOARD');
        expect(host.querySelector('.admin-skip-nav')?.getAttribute('href')).toBe('/#admin-main-content');
        expect(host.querySelector('main#admin-main-content')?.getAttribute('tabindex')).toBe('-1');
    });

    it('provides every admin section through the mobile route selector', () => {
        fixture.detectChanges();
        const routeSelector = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button#admin-mobile-route');

        expect(routeSelector?.textContent).toContain('ADMIN_NAV.DASHBOARD');
        routeSelector?.click();
        fixture.detectChanges();
        const options = TestBed.inject(DOCUMENT).querySelectorAll('[role=option]');
        expect(options).toHaveLength(ADMIN_ROUTE_COUNT);
        expect(Array.from(options).some(option => option.textContent.includes('ADMIN_NAV.FEATURES'))).toBe(true);
        expect(Array.from(options).some(option => option.textContent.includes('ADMIN_FEEDBACK.TITLE'))).toBe(true);
        expect(Array.from(options).some(option => option.textContent.includes('ADMIN_DMARC.TAB'))).toBe(true);
    });
});

it('keeps the Users navigation expanded on account pages and restores its previous preference after leaving', async () => {
    const fixture = await createShellAsync();
    const router = TestBed.inject(Router);
    const host = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    const toggle = host.querySelector<HTMLButtonElement>('fd-ui-sidebar button.fd-ui-sidebar__section-header');
    if (toggle === null) {
        throw new Error('Missing Users sidebar disclosure');
    }
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    toggle.click();
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(host.querySelector('fd-ui-sidebar a[href="/users/login-activity"]')).toBeNull();

    const sidebar = fixture.debugElement.query(By.directive(FdUiSidebarComponent)).injector.get(FdUiSidebarComponent);
    const staticSection = sidebar.sections().find(section => section.id !== 'users' && section.collapsible !== true);
    if (staticSection === undefined) {
        throw new Error('Expected a navigation section without a disclosure.');
    }
    sidebar.sectionToggled.emit({ section: staticSection });
    fixture.detectChanges();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    router.setUpLocationChangeListener();
    const usersUrl = '/users?search=reader#accounts';
    await router.navigateByUrl(usersUrl);
    await renderShellAsync(fixture);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(host.querySelector('fd-ui-sidebar a[href="/users/login-activity"]')).not.toBeNull();
    expect(host.querySelector('.admin-shell__page-header')).toBeNull();
    expect(host.querySelector('main')?.textContent).toContain('Section content');
    expect(host.querySelector('.admin-skip-nav')?.getAttribute('href')).toBe('/users?search=reader#admin-main-content');

    await router.navigateByUrl('/users-archive');
    await renderShellAsync(fixture);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    const back = firstValueFrom(router.events.pipe(filter(event => event instanceof NavigationEnd)));
    TestBed.inject(Location).back();
    const navigation = await back;
    expect(navigation.urlAfterRedirects).toBe(usersUrl);
    await renderShellAsync(fixture);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(host.querySelector('.admin-skip-nav')?.getAttribute('href')).toBe('/users?search=reader#admin-main-content');

    await router.navigateByUrl('/');
    await renderShellAsync(fixture);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(host.querySelector('h1')?.textContent.trim()).toBe('ADMIN_NAV.DASHBOARD');
});

describe('admin mail navigation', () => {
    it('places Mail after Accounts and shows the total unread count before visiting the inbox', async () => {
        const fixture = await createShellAsync();
        const router = TestBed.inject(Router);
        const getUnreadSummary = vi.spyOn(TestBed.inject(AdminMailInboxService), 'getUnreadSummary');
        await router.navigateByUrl('/users');
        await renderShellAsync(fixture);
        const host = fixture.nativeElement as HTMLElement;
        const links = Array.from(host.querySelectorAll('fd-ui-sidebar a'), link => link.getAttribute('href'));
        const firstRoutes = ['/', '/users', '/mail-inbox', '/users/login-activity'];
        expect(links.slice(0, firstRoutes.length)).toEqual(firstRoutes);
        expect(links.filter(route => route === '/mail-inbox')).toHaveLength(1);
        const badge = host.querySelector('fd-ui-sidebar a[href="/mail-inbox"] .fd-ui-sidebar__badge');
        expect(badge?.textContent.trim()).toBe(String(UNREAD_COUNT));

        const select = fixture.debugElement.query(By.directive(FdUiSelectComponent)).injector.get(FdUiSelectComponent);
        expect(select.options().find(option => option.value === '/mail-inbox')?.label).toBe('ADMIN_OUTGOING.MAIL (3)');
        await router.navigateByUrl('/users/login-activity');
        await renderShellAsync(fixture);
        expect(getUnreadSummary).toHaveBeenCalledOnce();
    });

    it.each(['/sign-in', '/unauthorized'])('does not load mail on %s or expose a previous count', async url => {
        const fixture = await createShellAsync();
        const router = TestBed.inject(Router);
        const getUnreadSummary = vi.spyOn(TestBed.inject(AdminMailInboxService), 'getUnreadSummary');
        await router.navigateByUrl(url);
        await renderShellAsync(fixture);
        expect(getUnreadSummary).not.toHaveBeenCalled();
        await router.navigateByUrl('/');
        await renderShellAsync(fixture);
        expect(getUnreadSummary).toHaveBeenCalledOnce();
        await router.navigateByUrl(url);
        await renderShellAsync(fixture);
        expect((fixture.nativeElement as HTMLElement).querySelector('fd-ui-sidebar .fd-ui-sidebar__badge')).toBeNull();
    });
});

describe('admin shell navigation', () => {
    it('keeps the bookmarked section and filters when the mobile navigation model is cleared', async () => {
        const fixture = await createShellAsync();
        const router = TestBed.inject(Router);
        const url = '/users/login-activity?search=reader';
        await router.navigateByUrl(url);
        await renderShellAsync(fixture);

        const select = fixture.debugElement.query(By.directive(FdUiSelectComponent)).injector.get(FdUiSelectComponent);
        select.value.set(null);
        await renderShellAsync(fixture);

        expect(router.url).toBe(url);
        expect((fixture.nativeElement as HTMLElement).querySelector('h1')?.textContent.trim()).toBe('ADMIN_NAV.LOGINS');
    });

    it('uses the actual selected mobile route and preserves the filters in the skip link', async () => {
        const fixture = await createShellAsync();
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        const router = TestBed.inject(Router);
        const routeSelector = element.querySelector<HTMLButtonElement>('button#admin-mobile-route');
        routeSelector?.click();
        fixture.detectChanges();
        const loginOption = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(option =>
            option.textContent.includes('ADMIN_NAV.LOGINS'),
        );
        expect(loginOption).toBeDefined();
        loginOption?.click();
        await renderShellAsync(fixture);
        expect(router.url).toBe('/users/login-activity');
        expect(element.querySelector('h1')?.textContent.trim()).toBe('ADMIN_NAV.LOGINS');

        await router.navigateByUrl('/users/login-activity?search=reader#old');
        await renderShellAsync(fixture);
        expect(element.querySelector('.admin-skip-nav')?.getAttribute('href')).toBe(
            '/users/login-activity?search=reader#admin-main-content',
        );
        expect(TestBed.inject(DOCUMENT).documentElement.getAttribute('data-app-ready')).toBe('true');
    });

    it.each([0, null])('hides the unread badge with count %s', async count => {
        const fixture = await createShellAsync(count);
        await TestBed.inject(Router).navigateByUrl('/mail-inbox');
        await renderShellAsync(fixture);

        const element = fixture.nativeElement as HTMLElement;
        const inboxTab = element.querySelector('fd-ui-tabs a[href="/mail-inbox"]');
        expect(inboxTab).not.toBeNull();
        expect(inboxTab?.querySelector('fd-ui-status-badge')).toBeNull();
        expect(element.querySelector('fd-ui-sidebar a[href="/mail-inbox"]')).toBeInstanceOf(HTMLAnchorElement);
        expect(element.querySelector('fd-ui-sidebar .fd-ui-sidebar__badge')).toBeNull();
    });

    it('keeps the mail tabs in sync and removes admin navigation on the sign-in screen', async () => {
        const fixture = await createShellAsync();
        const router = TestBed.inject(Router);
        const element = fixture.nativeElement as HTMLElement;
        await router.navigateByUrl('/mail-inbox');
        await renderShellAsync(fixture);
        expect(element.querySelector('h1')?.textContent.trim()).toBe('ADMIN_OUTGOING.MAIL');
        expect(element.querySelector('fd-ui-tabs [aria-current="page"]')?.getAttribute('href')).toBe('/mail-inbox');
        expect(element.querySelector('fd-ui-tabs a[href="/mail-inbox"] fd-ui-status-badge')?.textContent.trim()).toBe('3');
        expect(element.querySelector('fd-ui-tabs a[href="/outgoing-emails"] fd-ui-status-badge')).toBeNull();

        await router.navigateByUrl('/outgoing-emails');
        await renderShellAsync(fixture);
        expect(element.querySelector('fd-ui-tabs [aria-current="page"]')?.getAttribute('href')).toBe('/outgoing-emails');
        expect(element.querySelector('fd-ui-tabs a[href="/mail-inbox"] fd-ui-status-badge')?.textContent.trim()).toBe('3');

        await router.navigateByUrl('/mail-dmarc');
        await renderShellAsync(fixture);
        expect(element.querySelector('fd-ui-tabs [aria-current="page"]')?.getAttribute('href')).toBe('/mail-dmarc');

        await router.navigateByUrl('/sign-in');
        await renderShellAsync(fixture);
        expect(element.querySelector('.admin-shell--sign-in')).not.toBeNull();
        expect(element.querySelector('fd-ui-sidebar')).toBeNull();
        expect(element.querySelector('#admin-mobile-route')).toBeNull();
        expect(element.querySelector('fd-ui-tabs')).toBeNull();
        expect(element.querySelector('main')?.textContent).toContain('Section content');
    });
});
