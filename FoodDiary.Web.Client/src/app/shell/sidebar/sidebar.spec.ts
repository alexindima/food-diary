import { ChangeDetectionStrategy, Component, signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom, type Observable, of, Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../environments/environment';
import { provideTranslateTesting } from '../../../testing/translate-testing.module';
import { SIDEBAR_MOBILE_VIEWPORT_QUERY } from '../../config/runtime-ui.tokens';
import { DashboardService } from '../../features/dashboard/api/dashboard.service';
import { ASSISTANT_AVAILABLE } from '../../features/nutrition-assistant/contracts/assistant-availability';
import { AuthService } from '../../services/auth.service';
import { UnsavedChangesService } from '../../services/unsaved-changes.service';
import { UserService } from '../../shared/api/user.service';
import { NotificationService } from '../../shared/notifications/notification.service';
import { SidebarComponent } from './sidebar';
import type { MobileSheetId, SidebarActionItem, SidebarRouteItem } from './sidebar-lib/sidebar.models';

@Component({ template: '', changeDetection: ChangeDetectionStrategy.OnPush })
class SidebarRouteStubComponent {}

@Component({ template: 'Draft', changeDetection: ChangeDetectionStrategy.OnPush })
class SidebarEditorStubComponent {
    public readonly canLeaveAsync = vi.fn<() => Promise<boolean>>().mockResolvedValue(false);
}

type SidebarHarness = {
    closeMobileMenus: () => void;
    logoutAsync: () => Promise<void>;
    mobileSheet: WritableSignal<MobileSheetId>;
    onDirectRouteClick: (route: string, exact?: boolean) => void;
    onMobileAction: (action: SidebarActionItem['action']) => void;
    onRouteSelected: (item: SidebarRouteItem) => void;
    openAdminPanel: () => void;
    pendingRoute: WritableSignal<string | null>;
    toggleMobileFood: (trigger: HTMLElement) => void;
    toggleMobileUser: (trigger: HTMLElement) => void;
};

describe('SidebarComponent behavior', () => {
    beforeEach(setupSidebarTestEnvironment);
    afterEach(cleanupSidebarTestEnvironment);

    it('sets pending route for inactive navigation and clears it after navigation end', async () => {
        const { component, router } = createComponent();
        const harness = component as unknown as SidebarHarness;

        await router.navigateByUrl('/products');
        harness.onRouteSelected({ id: 'meals', icon: 'restaurant', labelKey: 'SIDEBAR.FOOD_DIARY', route: '/meals' });

        expect(harness.pendingRoute()).toBe('/meals');

        await router.navigateByUrl('/meals');

        expect(harness.pendingRoute()).toBeNull();
    });

    it.each([
        { url: '/meals?date=today#top', exact: true, pending: null },
        { url: '/meals;source=overview/123?tab=info#top', exact: false, pending: null },
        { url: '/meals/123', exact: true, pending: '/meals' },
        { url: '/meals-archive', exact: false, pending: '/meals' },
    ])('sets pending to $pending when selecting /meals from $url with exact=$exact', async ({ url, exact, pending }) => {
        const { component, router } = createComponent();
        const harness = component as unknown as SidebarHarness;
        await router.navigateByUrl(url);

        harness.onDirectRouteClick('/meals', exact);

        expect(harness.pendingRoute()).toBe(pending);
    });

    it('toggles desktop food and body sections through their controls', () => {
        const { fixture } = createComponent();
        const root = fixture.nativeElement as HTMLElement;
        const headers = [...root.querySelectorAll<HTMLButtonElement>('fd-sidebar-desktop button[aria-expanded]')];
        const food = headers.find(header => header.textContent.includes('SIDEBAR.FOOD_TRACKING'));
        const body = headers.find(header => header.textContent.includes('SIDEBAR.BODY_TRACKING'));
        if (food === undefined || body === undefined) {
            throw new Error('Expected both tracking section buttons.');
        }
        expect(food.getAttribute('aria-expanded')).toBe('true');
        expect(body.getAttribute('aria-expanded')).toBe('false');

        food.click();
        fixture.detectChanges();
        expect(food.getAttribute('aria-expanded')).toBe('false');
        expect(body.getAttribute('aria-expanded')).toBe('false');
        body.click();
        fixture.detectChanges();
        expect(body.getAttribute('aria-expanded')).toBe('true');
        expect(food.getAttribute('aria-expanded')).toBe('false');
    });

    it('closes mobile menus before forwarding mobile actions', () => {
        const { component } = createComponent();
        const harness = component as unknown as SidebarHarness;

        harness.toggleMobileFood(document.createElement('button'));
        harness.onMobileAction('openAdminPanel');

        expect(harness.mobileSheet()).toBeNull();
    });
});

describe('SidebarComponent mobile behavior', () => {
    beforeEach(setupSidebarTestEnvironment);
    afterEach(cleanupSidebarTestEnvironment);

    it('dismisses a mobile modal when the viewport switches to desktop', () => {
        const query = Object.assign(new EventTarget(), { matches: true });
        const { component } = createComponent({ mediaQuery: query as unknown as MediaQueryList });
        const harness = component as unknown as SidebarHarness;
        harness.toggleMobileFood(document.createElement('button'));
        query.matches = false;
        query.dispatchEvent(new Event('change'));
        expect(harness.mobileSheet(), 'A mobile modal must close when its navigation disappears').toBeNull();
    });

    it('leaves modal Escape handling to the shared layer and restores focus after explicit dismissal', () => {
        const { component } = createComponent();
        const harness = component as unknown as SidebarHarness;
        const trigger = document.createElement('button');
        const focusSpy = vi.spyOn(trigger, 'focus');

        harness.toggleMobileFood(trigger);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(harness.mobileSheet()).toBe('food');
        expect(focusSpy).not.toHaveBeenCalled();
        harness.closeMobileMenus();
        expect(harness.mobileSheet()).toBeNull();
        expect(focusSpy).toHaveBeenCalledOnce();
    });
});

describe('SidebarComponent logout ownership', () => {
    beforeEach(setupSidebarTestEnvironment);
    afterEach(cleanupSidebarTestEnvironment);

    it('does not restore focus to a removed mobile trigger when sign-out completes after destruction', async () => {
        const { authService, component, dialogService, fixture, unsavedHandler } = createComponent();
        const sidebar = component as unknown as SidebarHarness;
        const trigger = document.createElement('button');
        const focus = vi.spyOn(trigger, 'focus');
        const closed = new Subject<void>();
        dialogService.open.mockReturnValueOnce({ closed, close: closed.complete.bind(closed) });
        sidebar.toggleMobileUser(trigger);
        fixture.detectChanges();
        expect(sidebar.mobileSheet()).toBe('user');
        unsavedHandler.hasChanges.mockReturnValue(false);
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(true) });
        const signedOut = new Subject<void>();
        authService.onLogoutAsync.mockReturnValueOnce(firstValueFrom(signedOut));

        const pending = sidebar.logoutAsync();
        await vi.waitFor(() => {
            expect(authService.onLogoutAsync).toHaveBeenCalledExactlyOnceWith(true);
        });
        fixture.destroy();
        signedOut.next();
        await pending;
        expect(focus).not.toHaveBeenCalled();
    });

    it('does not open another dialog if a routed editor answers after destruction', async () => {
        const { authService, component, dialogService, fixture, unsavedHandler } = createComponent();
        const routerHarness = await RouterTestingHarness.create();
        const editor = await routerHarness.navigateByUrl('/editor', SidebarEditorStubComponent);
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(true) });
        const departure = new Subject<boolean>();
        editor.canLeaveAsync.mockReturnValueOnce(firstValueFrom(departure));

        const pending = (component as unknown as SidebarHarness).logoutAsync();
        await vi.waitFor(() => {
            expect(editor.canLeaveAsync).toHaveBeenCalledOnce();
        });
        fixture.destroy();
        departure.next(true);
        await pending;
        expect(dialogService.open).toHaveBeenCalledOnce();
        expect(unsavedHandler.hasChanges).not.toHaveBeenCalled();
        expect(authService.onLogoutAsync).not.toHaveBeenCalled();
    });

    it('does not end the session if a draft finishes saving after destruction', async () => {
        const { authService, component, dialogService, fixture, unsavedHandler } = createComponent();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(true) }).mockReturnValueOnce({ afterClosed: () => of('save') });
        const saved = new Subject<boolean>();
        unsavedHandler.save.mockReturnValueOnce(firstValueFrom(saved));

        const pending = (component as unknown as SidebarHarness).logoutAsync();
        await vi.waitFor(() => {
            expect(unsavedHandler.save).toHaveBeenCalledOnce();
        });
        fixture.destroy();
        saved.next(true);
        await pending;
        expect(authService.onLogoutAsync).not.toHaveBeenCalled();
    });

    it.each(['logout', 'save', 'discard'])('cancels a pending %s decision after destruction', async decision => {
        const { authService, component, dialogService, fixture, unsavedHandler } = createComponent();
        const confirmation = new Subject<unknown>();
        const close = vi.fn();
        if (decision !== 'logout') {
            dialogService.open.mockReturnValueOnce({ afterClosed: () => of(true) });
        }
        dialogService.open.mockReturnValueOnce({ afterClosed: () => confirmation, close });

        const pending = (component as unknown as SidebarHarness).logoutAsync();
        await vi.waitFor(() => {
            expect(confirmation.observed).toBe(true);
        });
        fixture.destroy();
        expect(confirmation.observed).toBe(false);
        confirmation.next(decision === 'logout' ? true : decision);
        await pending;
        expect(close).toHaveBeenCalledOnce();
        expect(unsavedHandler.save).not.toHaveBeenCalled();
        expect(unsavedHandler.discard).not.toHaveBeenCalled();
        expect(authService.onLogoutAsync).not.toHaveBeenCalled();
    });
});

describe('SidebarComponent logout behavior', () => {
    beforeEach(setupSidebarTestEnvironment);
    afterEach(cleanupSidebarTestEnvironment);

    it.each([false, true])('honors the active routed editor decision before ending the session: %s', async allowed => {
        const { authService, component, dialogService, unsavedHandler } = createComponent();
        const routerHarness = await RouterTestingHarness.create();
        const editor = await routerHarness.navigateByUrl('/editor', SidebarEditorStubComponent);
        const sidebar = component as unknown as SidebarHarness;
        unsavedHandler.hasChanges.mockReturnValue(false);
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(true) });
        editor.canLeaveAsync.mockResolvedValue(allowed);

        await sidebar.logoutAsync();

        expect(editor.canLeaveAsync).toHaveBeenCalledOnce();
        expect(authService.onLogoutAsync).toHaveBeenCalledTimes(allowed ? 1 : 0);
    });

    it('does not logout when unsaved changes confirmation is cancelled', async () => {
        const { authService, component, dialogService } = createComponent();
        const harness = component as unknown as SidebarHarness;
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(true) }).mockReturnValueOnce({ afterClosed: () => of(null) });

        await harness.logoutAsync();

        expect(authService.onLogoutAsync).not.toHaveBeenCalled();
    });

    it('does not logout when logout confirmation is cancelled', async () => {
        const { authService, component, dialogService, unsavedHandler } = createComponent();
        const harness = component as unknown as SidebarHarness;
        dialogService.open.mockReturnValue({ afterClosed: () => of(false) });

        await harness.logoutAsync();

        expect(unsavedHandler.hasChanges).not.toHaveBeenCalled();
        expect(authService.onLogoutAsync).not.toHaveBeenCalled();
    });

    it('discards unsaved changes before logout when confirmed', async () => {
        const { authService, component, dialogService, unsavedHandler } = createComponent();
        const harness = component as unknown as SidebarHarness;
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(true) }).mockReturnValueOnce({ afterClosed: () => of('discard') });

        await harness.logoutAsync();

        expect(unsavedHandler.discard).toHaveBeenCalledOnce();
        expect(authService.onLogoutAsync).toHaveBeenCalledWith(true);
    });

    it('saves unsaved changes before logout when requested', async () => {
        const { authService, component, dialogService, unsavedHandler } = createComponent();
        const harness = component as unknown as SidebarHarness;
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(true) }).mockReturnValueOnce({ afterClosed: () => of('save') });

        await harness.logoutAsync();

        expect(unsavedHandler.save).toHaveBeenCalledOnce();
        expect(authService.onLogoutAsync).toHaveBeenCalledWith(true);
    });
});

describe('SidebarComponent admin behavior', () => {
    beforeEach(setupSidebarTestEnvironment);
    afterEach(cleanupSidebarTestEnvironment);

    it('opens the admin origin with an account hint so it can restore its own session first', () => {
        const { authService, component } = createComponent();
        const harness = component as unknown as SidebarHarness;
        authService.isAdmin.set(true);
        environment.adminAppUrl = 'http://localhost:4300';
        const openAdminWindow = vi.spyOn(window, 'open').mockReturnValue(null);

        harness.openAdminPanel();

        expect(openAdminWindow).toHaveBeenCalledWith('http://localhost:4300/#account=sidebar-test-user', '_blank', 'noopener');
    });

    it('does not open the admin origin for a regular user', () => {
        const { component } = createComponent();
        const harness = component as unknown as SidebarHarness;
        const openAdminWindow = vi.spyOn(window, 'open').mockReturnValue(null);

        harness.openAdminPanel();

        expect(openAdminWindow).not.toHaveBeenCalled();
    });
});

function setupSidebarTestEnvironment(): void {
    TestBed.resetTestingModule();
    Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        value: vi.fn(() => ({
            matches: false,
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
        })),
    });
}

function cleanupSidebarTestEnvironment(): void {
    vi.restoreAllMocks();
}

type SidebarViewportOptions = { isMobileViewport?: boolean; mediaQuery?: MediaQueryList };

function configureSidebarViewport(options: SidebarViewportOptions): void {
    Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        value: vi.fn(
            () =>
                options.mediaQuery ?? {
                    matches: options.isMobileViewport ?? false,
                    addEventListener: vi.fn(),
                    removeEventListener: vi.fn(),
                },
        ),
    });
}

function createComponent(options: SidebarViewportOptions = {}): {
    authService: ReturnType<typeof createAuthServiceMock>;
    component: SidebarComponent;
    fixture: ComponentFixture<SidebarComponent>;
    dialogService: { open: ReturnType<typeof vi.fn> };
    router: Router;
    toastService: { error: ReturnType<typeof vi.fn> };
    unsavedHandler: { discard: ReturnType<typeof vi.fn>; hasChanges: ReturnType<typeof vi.fn>; save: ReturnType<typeof vi.fn> };
} {
    configureSidebarViewport(options);
    const authService = createAuthServiceMock();
    const dialogService = createDialogServiceMock();
    const toastService = { error: vi.fn() };
    const unsavedHandler = {
        discard: vi.fn(),
        hasChanges: vi.fn(() => true),
        save: vi.fn(),
    };

    TestBed.configureTestingModule({
        imports: [SidebarComponent],
        providers: [
            { provide: AuthService, useValue: authService },
            {
                provide: UserService,
                useValue: {
                    user: signal(null),
                    clearUser: vi.fn(),
                    getInfoSilently: vi.fn(() => of(null)),
                },
            },
            {
                provide: DashboardService,
                useValue: {
                    getSnapshotSilently: vi.fn(() =>
                        of({
                            dailyGoal: 0,
                            statistics: {
                                totalCalories: 0,
                            },
                        }),
                    ),
                },
            },
            {
                provide: NotificationService,
                useValue: {
                    unreadCount: signal(0),
                    notificationsRequested: signal(false),
                    ensureNotificationsLoaded: vi.fn(),
                },
            },
            { provide: UnsavedChangesService, useValue: { getHandler: vi.fn(() => unsavedHandler) } },
            { provide: FdUiDialogService, useValue: dialogService },
            { provide: FdUiToastService, useValue: toastService },
            provideTranslateTesting(),
            provideRouter([
                { path: 'editor', component: SidebarEditorStubComponent },
                { path: '**', component: SidebarRouteStubComponent },
            ]),
            { provide: SIDEBAR_MOBILE_VIEWPORT_QUERY, useValue: '(max-width: 767px)' },
        ],
    });

    const fixture = TestBed.createComponent(SidebarComponent);
    fixture.detectChanges();

    return {
        authService,
        component: fixture.componentInstance,
        fixture,
        dialogService,
        router: TestBed.inject(Router),
        toastService,
        unsavedHandler,
    };
}

function createAuthServiceMock(): {
    isAdmin: WritableSignal<boolean>;
    isAuthenticated: WritableSignal<boolean>;
    isDietologist: WritableSignal<boolean>;
    isPremium: WritableSignal<boolean>;
    getUserId: () => string;
    onLogoutAsync: ReturnType<typeof vi.fn>;
} {
    return {
        isAuthenticated: signal(true),
        getUserId: () => 'sidebar-test-user',
        isPremium: signal(false),
        isDietologist: signal(false),
        isAdmin: signal(false),
        onLogoutAsync: vi.fn().mockResolvedValue(void 0),
    };
}

function createDialogServiceMock(): {
    open: ReturnType<typeof vi.fn>;
} {
    return {
        open: vi.fn((): { afterClosed: () => Observable<null> } => ({
            afterClosed: () => of(null),
        })),
    };
}

describe('Sidebar assistant visibility', () => {
    beforeEach(setupSidebarTestEnvironment);
    afterEach(cleanupSidebarTestEnvironment);
    it('shows a single assistant link while the rollout is enabled', () => {
        const available = signal(true);
        TestBed.overrideProvider(ASSISTANT_AVAILABLE, { useValue: available });
        const { fixture } = createComponent();
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const links = (): number => root.querySelectorAll('a[href="/nutrition-assistant"]').length;
        expect(links()).toBe(1);
        available.set(false);
        fixture.detectChanges();
        expect(links()).toBe(0);
    });
});
