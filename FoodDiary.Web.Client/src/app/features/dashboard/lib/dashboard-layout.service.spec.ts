import { TestBed } from '@angular/core/testing';
import { type Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { UserService } from '../../../shared/api/user.service';
import type { DashboardLayoutSettings } from '../../../shared/models/user.data';
import { BrowserWindowService } from '../../../shared/platform/browser-window.service';
import { DashboardLayoutService } from './dashboard-layout.service';

const MOBILE_WIDTH = 500;
const DESKTOP_WIDTH = 1200;
const TABLET_WIDTH = 820;
const WEB_BREAKPOINT = 768;
const LAST_PHONE_WIDTH = WEB_BREAKPOINT - 1;
const WIDE_TABLET_WIDTH = 894;

describe('Dashboard Dynamics layout', () => {
    it('previews the profile layout at each width without locking the layout before the dashboard arrives', () => {
        const { service, resize } = setupService();
        const profile = { web: ['summary', 'weight'], mobile: ['hydration', 'nutrition-hidden'] };
        expect(service.loadingBlocks(profile)).toEqual(['summary', 'weight', 'nutrition']);
        resize(MOBILE_WIDTH);
        expect(service.loadingBlocks(profile)).toEqual(['summary', 'hydration']);
        service.initializeLayout({ mobile: ['summary', 'waist'] });
        expect(service.loadingBlocks(profile)).toEqual(['summary', 'waist', 'nutrition']);
    });

    it('keeps Dynamics visible for existing customized layouts and preserves its opt-out when enabling another card', () => {
        const { service, resize } = setupService();
        service.initializeLayout({ web: ['summary'], mobile: ['nutrition-hidden'] });
        expect(service.isBlockVisible('nutrition')).toBe(true);
        resize(MOBILE_WIDTH);
        expect(service.isBlockVisible('nutrition')).toBe(false);
        expect(service.visibleBlocks()).toEqual(['summary']);
        service.openSettings();
        service.toggleBlock('hydration');
        expect(service.isBlockVisible('nutrition')).toBe(false);
        expect(service.isBlockVisible('hydration')).toBe(true);
        service.discard();
        expect(service.isBlockVisible('nutrition')).toBe(false);
    });

    it.each([DESKTOP_WIDTH, MOBILE_WIDTH])('saves and restores Dynamics visibility at width %s', async width => {
        const { service, userService } = setupService(width);
        service.initializeLayout(null);
        expect(service.isBlockVisible('nutrition')).toBe(true);
        service.openSettings();
        service.toggleBlock('nutrition');
        expect(service.isBlockVisible('nutrition')).toBe(false);
        expect(service.shouldRenderBlock('nutrition')).toBe(true);
        expect(await service.saveAsync()).toBe(true);
        expect(service.shouldRenderBlock('nutrition')).toBe(false);
        const saved = requiredItem(userService.updateDashboardLayout.mock.calls, 0)[0];
        const key = width === DESKTOP_WIDTH ? 'web' : 'mobile';
        const otherKey = key === 'web' ? 'mobile' : 'web';
        expect(saved[key]).toContain('nutrition-hidden');
        expect(saved[otherKey]).not.toContain('nutrition-hidden');
        service.openSettings();
        service.toggleBlock('nutrition');
        expect(service.isBlockVisible('nutrition')).toBe(true);
        service.discard();
        expect(service.shouldRenderBlock('nutrition')).toBe(false);
    });
});

describe('Dashboard selection by viewport', () => {
    it.each([
        [LAST_PHONE_WIDTH, 'mobile'],
        [WEB_BREAKPOINT, 'web'],
        [WEB_BREAKPOINT + 1, 'web'],
        [TABLET_WIDTH, 'web'],
        [WIDE_TABLET_WIDTH - 1, 'web'],
        [WIDE_TABLET_WIDTH, 'web'],
    ] as const)('uses the %i px viewport for loading, editing and saving the %s selection', async (width, key) => {
        const { service, userService } = setupService(width);
        const layout = { web: ['summary', 'weight'], mobile: ['summary', 'waist'] };
        expect(service.layoutKey()).toBe(key);
        expect(service.loadingBlocks(layout)).toEqual([...layout[key], 'nutrition']);
        service.initializeLayout(layout);
        expect(service.visibleBlocks()).toEqual(layout[key]);
        service.openSettings();
        service.toggleBlock('hydration');
        expect(await service.saveAsync()).toBe(true);
        const expected = ['summary', 'hydration', ...layout[key].slice(1)];
        expect(userService.updateDashboardLayout).toHaveBeenCalledExactlyOnceWith({ ...layout, [key]: expected });
        expect(service.visibleBlocks()).toEqual(expected);
    });

    it('preserves edits to both layouts when crossing the breakpoint before saving', async () => {
        const { service, userService, resize } = setupService(LAST_PHONE_WIDTH);
        service.initializeLayout({ web: ['summary', 'weight'], mobile: ['summary', 'waist'] });
        service.openSettings();
        service.toggleBlock('waist');
        resize(WEB_BREAKPOINT);
        expect(service.visibleBlocks()).toEqual(['summary', 'weight']);
        service.toggleBlock('hydration');
        resize(TABLET_WIDTH);
        expect(service.visibleBlocks()).toEqual(['summary', 'hydration', 'weight']);
        resize(LAST_PHONE_WIDTH);
        expect(service.visibleBlocks()).toEqual(['summary']);
        expect(await service.saveAsync()).toBe(true);
        expect(userService.updateDashboardLayout).toHaveBeenCalledExactlyOnceWith({
            web: ['summary', 'hydration', 'weight'],
            mobile: ['summary'],
        });
    });

    it('uses the configured fallback without a viewport and stops observing when destroyed', () => {
        const { service, resize } = setupService(0);
        expect(service.layoutKey()).toBe('web');
        resize(LAST_PHONE_WIDTH);
        expect(service.layoutKey()).toBe('mobile');
        TestBed.resetTestingModule();
        resize(TABLET_WIDTH);
        expect(service.layoutKey()).toBe('mobile');
    });
});

describe('DashboardLayoutService', () => {
    it('normalizes incoming layout and keeps summary visible first', () => {
        const { service, resize } = setupService();

        service.initializeLayout({
            web: ['hydration', 'unknown', 'hydration'],
            mobile: [],
        });

        expect(service.visibleBlocks()).toEqual(['summary', 'hydration']);

        resize(MOBILE_WIDTH);
        expect(service.visibleBlocks()[0]).toBe('summary');
        expect(service.visibleBlocks()).toContain('meals');
    });

    it('tracks layout changes during editing and persists changed layout on save', async () => {
        const { service, userService } = setupService();

        service.initializeLayout({ web: ['summary', 'hydration'], mobile: ['summary'] });
        service.openSettings();
        service.toggleBlock('hydration');

        expect(service.hasLayoutChanges()).toBe(true);

        expect(await service.saveAsync()).toBe(true);

        expect(service.isEditingLayout()).toBe(false);
        expect(userService.updateDashboardLayout).toHaveBeenCalledWith({
            web: ['summary'],
            mobile: ['summary'],
        });
    });

    it('does not persist unchanged layout when closing settings', () => {
        const { service, userService } = setupService();

        service.initializeLayout({ web: ['summary', 'hydration'], mobile: ['summary'] });
        service.openSettings();
        service.openSettings();

        expect(userService.updateDashboardLayout).not.toHaveBeenCalled();
    });

    it('restores the snapshot on discard', () => {
        const { service, userService } = setupService();

        service.initializeLayout({ web: ['summary', 'hydration'], mobile: ['summary'] });
        service.openSettings();
        service.toggleBlock('hydration');
        service.discard();

        expect(service.isEditingLayout()).toBe(false);
        expect(service.visibleBlocks()).toEqual(['summary', 'hydration']);
        expect(userService.updateDashboardLayout).not.toHaveBeenCalled();
    });
});

describe('Dashboard layout for partial profiles', () => {
    it('uses desktop defaults and keeps the stored mobile layout when the user saves a desktop change', async () => {
        const { service, userService, resize } = setupService();
        const mobile = ['summary', 'fasting'];
        service.initializeLayout({ mobile, setupHintDismissed: true });
        expect(service.isBlockVisible('hydration')).toBe(true);
        expect(service.layoutSettings().setupHintDismissed).toBe(true);

        service.openSettings();
        service.toggleBlock('hydration');
        await expect(service.saveAsync()).resolves.toBe(true);

        expect(userService.updateDashboardLayout).toHaveBeenCalledOnce();
        const [saved] = requiredItem(userService.updateDashboardLayout.mock.calls, 0);
        expect(saved.web).toEqual(['summary', 'meals', 'fasting', 'cycle', 'weight', 'waist', 'tdee', 'advice']);
        expect(saved.mobile).toEqual(mobile);
        expect(service.isBlockVisible('hydration')).toBe(false);
        resize(MOBILE_WIDTH);
        expect(service.visibleBlocks()).toEqual(mobile);
    });
});

describe('Dashboard layout invariants', () => {
    it('does not hide the summary or change visibility outside editing mode', () => {
        const { service, userService } = setupService();
        service.initializeLayout({ web: ['summary', 'hydration'], mobile: ['summary'] });
        service.toggleBlock('hydration');
        expect(service.visibleBlocks()).toEqual(['summary', 'hydration']);
        service.openSettings();
        service.toggleBlock('summary');
        void service.saveAsync();
        expect(service.visibleBlocks()).toEqual(['summary', 'hydration']);
        expect(userService.updateDashboardLayout).not.toHaveBeenCalled();
    });

    it('keeps desktop and mobile visibility independent and restores both on discard', () => {
        const { service, resize } = setupService();
        service.initializeLayout({ web: ['summary', 'hydration'], mobile: ['summary', 'meals'] });
        service.openSettings();
        service.toggleBlock('hydration');
        resize(MOBILE_WIDTH);
        expect(service.visibleBlocks()).toEqual(['summary', 'meals']);
        service.toggleBlock('meals');
        service.discard();
        expect(service.visibleBlocks()).toEqual(['summary', 'meals']);
        resize(DESKTOP_WIDTH);
        expect(service.visibleBlocks()).toEqual(['summary', 'hydration']);
    });

    it('renders hidden cards only while editing and ignores subsequent snapshot initialization', () => {
        const { service } = setupService();
        service.initializeLayout({ web: ['summary'], mobile: ['summary'] });
        expect(service.shouldRenderBlock('hydration')).toBe(false);
        service.openSettings();
        expect(service.shouldRenderBlock('hydration')).toBe(true);
        service.toggleBlock('hydration');
        service.initializeLayout({ web: ['summary', 'meals'], mobile: ['summary'] });
        expect(service.visibleBlocks()).toEqual(['summary', 'hydration']);
    });
});

describe('Dashboard layout persistence', () => {
    it.each([false, true])('does not overwrite a dismissed hint when saving a layout initialized with dismissal=%s', async dismissed => {
        const { service, userService } = setupService();
        service.initializeLayout({ web: ['summary', 'hydration'], mobile: ['summary'], setupHintDismissed: dismissed });
        userService.updateDashboardLayout.mockReturnValueOnce(
            of({ dashboardLayout: { web: ['summary'], mobile: ['summary'], setupHintDismissed: true } }),
        );
        service.openSettings();
        service.toggleBlock('hydration');

        expect(await service.saveAsync()).toBe(true);
        expect(userService.updateDashboardLayout).toHaveBeenCalledWith({
            web: ['summary'],
            mobile: ['summary'],
        });
        expect(service.layoutSettings().setupHintDismissed).toBe(true);
    });

    it('keeps the chosen layout when a successful response omits the layout', async () => {
        const { service, userService } = setupService();
        userService.updateDashboardLayout.mockReturnValueOnce(of({}));
        service.initializeLayout({ web: ['summary', 'hydration'], mobile: ['summary'] });
        service.openSettings();
        service.toggleBlock('hydration');
        expect(await service.saveAsync()).toBe(true);
        expect(service.visibleBlocks()).toEqual(['summary']);
        expect(service.hasLayoutChanges()).toBe(false);
        expect(service.isEditingLayout()).toBe(false);
    });

    it('normalizes the layout returned by the server', async () => {
        const { service, userService } = setupService();
        userService.updateDashboardLayout.mockReturnValueOnce(
            of({ dashboardLayout: { web: ['weight', 'weight', 'unknown'], mobile: ['summary'] } }),
        );
        service.initializeLayout({ web: ['summary'], mobile: ['summary'] });
        expect(service.hasAsideBlocks()).toBe(false);
        service.openSettings();
        service.toggleBlock('hydration');
        expect(await service.saveAsync()).toBe(true);
        expect(service.visibleBlocks()).toEqual(['summary', 'weight']);
        expect(service.hasAsideBlocks()).toBe(true);
    });

    it('does not apply a late save response after destruction', () => {
        const { service, userService } = setupService();
        const pending = new Subject<{ dashboardLayout: DashboardLayoutSettings }>();
        userService.updateDashboardLayout.mockReturnValueOnce(pending);
        service.initializeLayout({ web: ['summary'], mobile: ['summary'] });
        service.openSettings();
        service.toggleBlock('hydration');
        void service.saveAsync();
        TestBed.resetTestingModule();
        expect(pending.observed).toBe(false);
        pending.next({ dashboardLayout: { web: ['summary', 'weight'], mobile: ['summary'] } });
        expect(service.visibleBlocks()).toEqual(['summary', 'hydration']);
    });
});

describe('Dashboard layout save recovery', () => {
    it.each([of(null), throwError(() => new Error('offline'))])(
        'keeps an unsaved draft after a failed request and retries',
        async failed => {
            const { service, userService } = setupService();
            service.initializeLayout({ web: ['summary', 'hydration'], mobile: ['summary', 'meals'] });
            service.openSettings();
            service.toggleBlock('hydration');
            userService.updateDashboardLayout.mockReturnValueOnce(failed);
            expect(await service.saveAsync()).toBe(false);
            expect(service.saveFailed()).toBe(true);
            expect(service.isEditingLayout()).toBe(true);
            expect(service.hasLayoutChanges()).toBe(true);
            expect(service.visibleBlocks()).toEqual(['summary']);
            expect(await service.saveAsync()).toBe(true);
            expect(service.saveFailed()).toBe(false);
            expect(service.hasLayoutChanges()).toBe(false);
            expect(userService.updateDashboardLayout).toHaveBeenLastCalledWith({ web: ['summary'], mobile: ['summary', 'meals'] });
        },
    );

    it('locks the draft during save and keeps repeated save calls idempotent', async () => {
        const { service, userService } = setupService();
        const pending = new Subject<{ dashboardLayout: DashboardLayoutSettings }>();
        service.initializeLayout({ web: ['summary', 'hydration'], mobile: ['summary'] });
        service.openSettings();
        service.toggleBlock('hydration');
        userService.updateDashboardLayout.mockReturnValueOnce(pending);
        const save = service.saveAsync();
        const duplicateSave = service.saveAsync();
        expect(service.isSaving()).toBe(true);
        expect(service.hasLayoutChanges()).toBe(true);
        service.toggleBlock('meals');
        service.openSettings();
        service.discard();
        expect(service.visibleBlocks()).toEqual(['summary']);
        expect(service.isEditingLayout()).toBe(true);
        expect(userService.updateDashboardLayout).toHaveBeenCalledOnce();
        pending.next({ dashboardLayout: { web: ['summary'], mobile: ['summary'] } });
        pending.complete();
        expect(await save).toBe(true);
        expect(await duplicateSave).toBe(true);
        expect(service.isSaving()).toBe(false);
        expect(service.isEditingLayout()).toBe(false);

        expect(await service.saveAsync()).toBe(true);
        expect(userService.updateDashboardLayout).toHaveBeenCalledOnce();
    });
});

function setupService(width = DESKTOP_WIDTH): {
    service: DashboardLayoutService;
    resize: (width: number) => void;
    userService: {
        updateDashboardLayout: Mock<(layout: DashboardLayoutSettings) => Observable<{ dashboardLayout?: DashboardLayoutSettings } | null>>;
    };
} {
    const userService = {
        updateDashboardLayout: vi.fn((layout: DashboardLayoutSettings) => of({ dashboardLayout: layout })),
    };
    let viewportWidth = width;
    let listener: (() => void) | undefined;
    const browserWindow = {
        getViewportWidth: (): number => viewportWidth,
        onResize: (update: () => void): (() => void) => {
            listener = update;
            return (): void => {
                listener = undefined;
            };
        },
    };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            DashboardLayoutService,
            { provide: UserService, useValue: userService },
            { provide: BrowserWindowService, useValue: browserWindow },
        ],
    });

    return {
        service: TestBed.inject(DashboardLayoutService),
        resize: (nextWidth): void => {
            viewportWidth = nextWidth;
            listener?.();
        },
        userService,
    };
}
