import { NgTemplateOutlet, registerLocaleData } from '@angular/common';
import ru from '@angular/common/locales/ru';
import { type DebugElement, NO_ERRORS_SCHEMA, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiPreventUnloadDirective } from 'fd-ui-kit';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { firstValueFrom, of, Subject } from 'rxjs';
import { describe, expect, it, type MockInstance, onTestFinished, vi } from 'vitest';

import { nutritionMealFixture } from '../../../../testing/nutrition-details.fixtures';
import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { NavigationService } from '../../../services/navigation.service';
import { type UnsavedChangesHandler, UnsavedChangesService } from '../../../services/unsaved-changes.service';
import { PasskeyOfferService } from '../../../shared/auth/passkey-offer.service';
import { UserFacade } from '../../../shared/lib/user.facade';
import type { FastingSession } from '../../../shared/models/fasting.data';
import type { Meal } from '../../../shared/models/meal.data';
import { calendarDate, utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { User } from '../../../shared/models/user.data';
import { ViewportService } from '../../../shared/platform/viewport.service';
import { ThemeService } from '../../../shared/theme/theme.service';
import { LocalizedTourDefinitionService } from '../../../shared/tours/localized-tour-definition.service';
import { AiMealCreateFacade } from '../../meals/contracts/ai-meal-create';
import type { TdeeInsightDialogAction } from '../dialogs/tdee-insight-dialog/tdee-insight-dialog-lib/tdee-insight-dialog.types';
import { DashboardFacade } from '../lib/dashboard.facade';
import { DashboardLayoutService } from '../lib/dashboard-layout.service';
import { DashboardSetupFacade } from '../lib/dashboard-setup.facade';
import { DashboardComponent } from './dashboard';
import { DashboardTdeeBlockComponent } from './dashboard-sections/dashboard-tdee-block/dashboard-tdee-block';

registerLocaleData(ru);
const WATER_AMOUNT = 250;
const CALORIE_TARGET = 2100;
const ONE_HOUR_MS = 3600000;
const DESKTOP_DASHBOARD_WIDTH = 1024;
const NARROW_DASHBOARD_WIDTH = 420;

// Keep the production page template and its bindings. Child components have their own
// DOM tests; this suite isolates page orchestration from HTTP, overlays and defer timing.
describe('Dashboard page composition', () => {
    it.each([true, false])('opens all meals for the selected day (today=%s)', async isToday => {
        const { child, facade, fixture, navigation } = await setupAsync();
        const selectedDate = new Date(isToday ? '2026-10-28T00:00:00' : '2026-09-30T00:00:00');
        facade.selectedDate.set(selectedDate);
        facade.isTodaySelected.set(isToday);
        fixture.detectChanges();

        child('fd-dashboard-meals-block').triggerEventHandler('viewAll');

        expect(navigation.navigateToMealListAsync).toHaveBeenCalledExactlyOnceWith(selectedDate);
    });

    it('shows a retryable load error instead of empty cards when the initial snapshot fails', async () => {
        const { facade, fixture, host } = await setupAsync();
        facade.hasSnapshot.set(false);
        facade.loadError.set('DASHBOARD.LOAD_ERROR');
        fixture.detectChanges();
        expect(host.querySelector('[role="alert"]')?.textContent).toContain('DASHBOARD.LOAD_ERROR');
        expect(host.querySelector('fd-dashboard-summary-block')).toBeNull();
        expect(host.querySelector('fd-dashboard-hydration-block')).toBeNull();
        const retry = host.querySelector('[role="alert"] fd-ui-button') as HTMLElement;
        retry.click();
        expect(facade.reload).toHaveBeenCalledWith(true);
    });
});

describe('Dashboard page composition loading', () => {
    it('renders an initial loader without actionable cards, then keeps existing cards during refresh', async () => {
        const { facade, fixture, host } = await setupAsync();
        facade.isLoading.set(true);
        facade.hasSnapshot.set(false);
        fixture.detectChanges();
        expect(host.querySelector('.dashboard__loader')).not.toBeNull();
        expect(host.querySelector('fd-dashboard-summary-block')).toBeNull();
        facade.hasSnapshot.set(true);
        fixture.detectChanges();
        expect(host.querySelector('.dashboard__loader')).toBeNull();
        expect(host.querySelector('fd-dashboard-summary-block')).not.toBeNull();
        expect(host.querySelector('.dashboard__refresh-overlay[role="status"]')).not.toBeNull();
    });

    it.each([true, false])('places exactly one hydration card in the correct column (mobile=%s)', async mobile => {
        const { fixture, host, viewport } = await setupAsync();
        viewport.isMobile.set(mobile);
        fixture.detectChanges();
        expect(host.querySelectorAll('fd-dashboard-hydration-block')).toHaveLength(1);
        const hydration = host.querySelector('fd-dashboard-hydration-block');
        expect(hydration?.closest('.dashboard__column--aside') instanceof Element).toBe(!mobile);
        if (mobile) {
            const main = host.querySelector('.dashboard__column');
            expect(Array.from(main?.children ?? []).map(child => child.tagName)).toEqual(
                expect.arrayContaining(['FD-DASHBOARD-SUMMARY-BLOCK', 'FD-DASHBOARD-HYDRATION-BLOCK', 'FD-DASHBOARD-MEALS-BLOCK']),
            );
            expect(hydration?.nextElementSibling?.tagName).toBe('FD-DASHBOARD-MEALS-BLOCK');
        }
        viewport.isMobile.set(!mobile);
        fixture.detectChanges();
        expect(host.querySelectorAll('fd-dashboard-hydration-block')).toHaveLength(1);
        expect(host.querySelector('fd-dashboard-hydration-block')?.closest('.dashboard__column--aside') instanceof Element).toBe(mobile);
    });

    it('makes a historical date read-only for quick additions and marks TDEE as current', async () => {
        const { facade, fixture, host, viewport, child } = await setupAsync();
        viewport.isMobile.set(true);
        facade.isTodaySelected.set(false);
        fixture.detectChanges();
        expect(host.querySelector('fd-dashboard-quick-add')).toBeNull();
        expect(child('fd-dashboard-hydration-block').properties['canAdd']).toBe(false);
        expect(child('fd-dashboard-tdee-block').properties['isHistorical']).toBe(true);
        expect(child('fd-dashboard-fasting-block').properties['shouldRender']).toBe(false);
        expect(host.querySelector('fd-dashboard-hydration-block')?.closest('.dashboard__column--aside')).toBeInstanceOf(Element);
        facade.isTodaySelected.set(true);
        fixture.detectChanges();
        expect(host.querySelector('fd-dashboard-quick-add')).not.toBeNull();
        expect(child('fd-dashboard-hydration-block').properties['canAdd']).toBe(true);
        expect(child('fd-dashboard-tdee-block').properties['isHistorical']).toBe(false);
    });

    it('passes the meal count through even when the recorded calories are zero', async () => {
        const { fixture, facade, child } = await setupAsync();
        facade.snapshot.set({ dailyGoal: 2000, meals: { total: 1 } });
        fixture.detectChanges();
        expect(child('fd-dashboard-summary-block').properties['data']).toEqual(expect.objectContaining({ mealCount: 1, dailyConsumed: 0 }));
    });

    it('prioritizes an active fast once and does not jump when refreshed into an eating phase', async () => {
        const { fixture, facade, host } = await setupAsync(true);
        const firstBlock = (): string | undefined => host.querySelector('.dashboard__column')?.firstElementChild?.tagName;
        expect(firstBlock()).toBe('FD-DASHBOARD-FASTING-BLOCK');
        facade.currentFastingSession.set({ ...activeFast(), planType: 'Cyclic', occurrenceKind: 'EatDay' });
        fixture.detectChanges();
        expect(firstBlock()).toBe('FD-DASHBOARD-FASTING-BLOCK');
        expect(host.querySelectorAll('fd-dashboard-fasting-block')).toHaveLength(1);
        facade.isTodaySelected.set(false);
        fixture.detectChanges();
        expect(firstBlock()).toBe('FD-DASHBOARD-SUMMARY-BLOCK');
    });

    it('waits for the initial snapshot before deciding fasting priority', async () => {
        const { fixture, facade, host } = await setupAsync(false, true);
        facade.currentFastingSession.set(activeFast());
        facade.fastingIsActive.set(true);
        facade.hasSnapshot.set(true);
        facade.isLoading.set(false);
        fixture.detectChanges();
        expect(host.querySelector('.dashboard__column')?.firstElementChild?.tagName).toBe('FD-DASHBOARD-FASTING-BLOCK');
    });
});

it('renders a zero-meal summary without a snapshot and updates it when the snapshot arrives', async () => {
    const { fixture, facade, child } = await setupAsync();
    facade.snapshot.set(null);
    facade.hasSnapshot.set(false);
    fixture.detectChanges();
    expect(child('fd-dashboard-summary-block').properties['data']).toEqual(expect.objectContaining({ mealCount: 0, dailyConsumed: 0 }));

    facade.snapshot.set({ dailyGoal: CALORIE_TARGET, meals: { total: 1 } });
    facade.hasSnapshot.set(true);
    fixture.detectChanges();
    expect(child('fd-dashboard-summary-block').properties['data']).toEqual(expect.objectContaining({ mealCount: 1, dailyConsumed: 0 }));
});

describe('Dashboard page actions', () => {
    it('moves the single layout action between the header and the end of the mobile dashboard', async () => {
        const { fixture, host, viewport, layout, child } = await setupAsync();
        const action = '[data-tour-id="dashboard-layout-settings"]';
        const label = 'DASHBOARD.ACTIONS.OPEN_SETTINGS';
        expect(host.querySelectorAll(action)).toHaveLength(1);
        expect(host.querySelector(`fd-page-header ${action}`)).toBeInstanceOf(HTMLElement);
        expect(child(action).properties['fdUiHint']).toBe(label);
        expect(child(action).properties['ariaLabel']).toBe(label);

        viewport.isMobile.set(true);
        fixture.detectChanges();
        expect(host.querySelectorAll(action)).toHaveLength(1);
        expect(host.querySelector(`fd-page-header ${action}`)).toBeNull();
        const mobile = host.querySelector(`.dashboard__grid + .dashboard__mobile-settings ${action}`);
        expect(mobile).toBeInstanceOf(HTMLElement);
        expect(mobile?.textContent).toContain(label);
        child(action).triggerEventHandler('click');
        expect(layout.openSettings).toHaveBeenCalledOnce();

        layout.isEditingLayout.set(true);
        fixture.detectChanges();
        expect(mobile?.textContent).toContain('DASHBOARD.SETTINGS.DONE');
        expect(child('fd-dashboard-edit-hint').properties['actionLabel']).toBe('DASHBOARD.SETTINGS.DONE');
        layout.hasLayoutChanges.set(true);
        fixture.detectChanges();
        expect(mobile?.textContent).toContain('DASHBOARD.SETTINGS.SAVE');

        viewport.isMobile.set(false);
        fixture.detectChanges();
        expect(host.querySelectorAll(action)).toHaveLength(1);
        expect(host.querySelector('.dashboard__mobile-settings')).toBeNull();
        expect(child(`fd-page-header ${action}`).properties['ariaPressed']).toBe(true);
    });

    it('disables date editing, hides quick add and toggles cards instead of navigating in layout mode', async () => {
        const { fixture, layout, host, child, navigation, facade } = await setupAsync();
        layout.isEditingLayout.set(true);
        fixture.detectChanges();
        expect(host.querySelector('.dashboard--editing')).not.toBeNull();
        expect(host.querySelector('fd-dashboard-quick-add')).toBeNull();
        expect(child('fd-ui-date-picker-button').properties['disabled']).toBe(true);
        child('fd-dashboard-fasting-block').triggerEventHandler('blockClick');
        child('fd-dashboard-tdee-block').triggerEventHandler('blockClick', new MouseEvent('click'));
        expect(layout.toggleBlock.mock.calls).toEqual([['fasting'], ['tdee']]);
        expect(navigation.navigateToFastingAsync).not.toHaveBeenCalled();
        expect(facade.openTdeeDetailsAsync).not.toHaveBeenCalled();
        child('fd-dashboard-edit-hint').triggerEventHandler('save');
        expect(layout.saveAsync).toHaveBeenCalledOnce();
    });

    it('connects card actions to the correct facade and navigation operations', async () => {
        const { child, facade, navigation } = await setupAsync();
        child('fd-dashboard-hydration-block').triggerEventHandler('addClick', WATER_AMOUNT);
        child('fd-dashboard-hydration-block').triggerEventHandler('goalAction');
        child('fd-dashboard-meals-block').triggerEventHandler('open', { id: 'meal-42' });
        child('fd-dashboard-meals-block').triggerEventHandler('favoriteToggle', { id: 'meal-42' });
        child('fd-dashboard-meals-block').triggerEventHandler('add', 'Lunch');
        child('fd-dashboard-meals-block').triggerEventHandler('viewAll');
        child('fd-dashboard-tdee-block').triggerEventHandler('applyGoal', CALORIE_TARGET);
        child('fd-dashboard-fasting-block').triggerEventHandler('blockClick');
        expect(facade.addHydration).toHaveBeenCalledExactlyOnceWith(WATER_AMOUNT);
        expect(facade.openMealDetailsAsync).toHaveBeenCalledExactlyOnceWith('meal-42');
        expect(facade.toggleMealFavorite).toHaveBeenCalledExactlyOnceWith('meal-42');
        expect(facade.applyTdeeGoal).toHaveBeenCalledExactlyOnceWith(CALORIE_TARGET);
        expect(navigation.navigateToGoalsAsync).toHaveBeenCalledOnce();
        expect(navigation.navigateToMealAddAsync).toHaveBeenCalledExactlyOnceWith('Lunch', { manual: true });
        expect(navigation.navigateToMealListAsync).toHaveBeenCalledOnce();
        expect(navigation.navigateToFastingAsync).toHaveBeenCalledOnce();
    });
});

describe('Dashboard calendar and route lifetime', () => {
    it('updates the URL from the calendar and responds to browser date navigation', async () => {
        const { child, router, fixture, facade } = await setupAsync();
        child('fd-ui-date-picker-button').triggerEventHandler('valueChange', new Date('2026-09-03T00:00:00'));
        expect(router.navigate).toHaveBeenCalledWith(
            [],
            expect.objectContaining({ queryParams: { date: '2026-09-03' }, queryParamsHandling: 'merge' }),
        );
        router.navigate.mockClear();
        child('fd-ui-date-picker-button').triggerEventHandler('valueChange', null);
        expect(router.navigate).not.toHaveBeenCalled();
        fixture.componentRef.setInput('date', ['2026-09-02', '2026-09-03']);
        fixture.detectChanges();
        expect(facade.setSelectedDate).toHaveBeenLastCalledWith(new Date('2026-09-02T00:00:00'));
        fixture.componentRef.setInput('date', '2026-09-03');
        fixture.detectChanges();
        expect(facade.setSelectedDate).toHaveBeenLastCalledWith(new Date('2026-09-03T00:00:00'));
    });

    it('follows today when the route has no valid explicit date', async () => {
        const { facade, fixture } = await setupAsync();
        fixture.componentRef.setInput('date', '2026-09-03');
        fixture.detectChanges();
        fixture.componentRef.setInput('date', undefined);
        fixture.detectChanges();
        expect(facade.setSelectedDate).toHaveBeenLastCalledWith(undefined);
        fixture.componentRef.setInput('date', 'invalid');
        fixture.detectChanges();
        expect(facade.setSelectedDate).toHaveBeenLastCalledWith(undefined);
    });

    it('updates the calendar locale and dated title when the language changes', async () => {
        const { fixture, facade, child } = await setupAsync();
        const translate = TestBed.inject(TranslateService);
        facade.isTodaySelected.set(false);
        facade.selectedDate.set(new Date('2026-09-03T00:00:00'));
        translate.use('ru');
        fixture.detectChanges();
        expect(child('fd-ui-date-picker-button').properties['locale']).toBe('ru');
        expect(child('fd-ui-date-picker-button').properties['ariaLabel']).toContain('сентября');
        translate.use('en');
        fixture.detectChanges();
        expect(child('fd-ui-date-picker-button').properties['locale']).toBe('en');
        expect(child('fd-ui-date-picker-button').properties['ariaLabel']).toContain('September');
    });

    it('unregisters the same unsaved-changes handler when leaving the page', async () => {
        const { fixture, unsaved } = await setupAsync();
        const handler: unknown = unsaved.register.mock.calls[0]?.[0];
        expect(handler).toBeDefined();
        fixture.destroy();
        expect(unsaved.clear).toHaveBeenCalledExactlyOnceWith(handler);
    });
});

describe('Dashboard layout draft protection', () => {
    it.each([false, true])('returns the asynchronous save result to the navigation guard (saved=%s)', async saved => {
        const { layout, unsaved } = await setupAsync();
        const pendingSave = firstValueFrom(of(saved));
        layout.saveAsync.mockReturnValue(pendingSave);
        const handler = unsaved.register.mock.calls[0]?.[0] as UnsavedChangesHandler;
        expect(handler.save()).toBe(pendingSave);
        expect(await handler.save()).toBe(saved);
    });

    it('warns before unloading only while a dashboard draft has changes', async () => {
        const { layout, fixture } = await setupAsync();
        const clean = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(clean);
        expect(clean.defaultPrevented).toBe(false);
        layout.hasLayoutChanges.set(true);
        fixture.detectChanges();
        const dirty = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(dirty);
        expect(dirty.defaultPrevented).toBe(true);
        layout.hasLayoutChanges.set(false);
        fixture.detectChanges();
        const saved = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(saved);
        expect(saved.defaultPrevented).toBe(false);
    });
});

describe('Dashboard TDEE dialog continuation', () => {
    it('does not follow a TDEE action once the dashboard is destroyed', async () => {
        const { fixture, facade, navigation } = await setupAsync(false, false, { renderTdee: true });
        const closed = new Subject<TdeeInsightDialogAction>();
        facade.openTdeeDetailsAsync.mockReturnValueOnce(firstValueFrom(closed));
        const pending = fixture.componentInstance['openTdeeDetailsAsync']();
        closed.next({ type: 'goals' });
        fixture.destroy();
        await pending;
        expect(navigation.navigateToGoalsAsync).not.toHaveBeenCalled();
    });

    it.each([
        ['profile', 'navigateToProfileAsync', []],
        ['meal', 'navigateToMealAddAsync', [undefined, { manual: true }]],
        ['weight', 'navigateToWeightHistoryAsync', []],
        ['goals', 'navigateToGoalsAsync', []],
        [undefined, undefined, []],
    ] as const)('continues to %s only after the insight dialog closes', async (type, method, routeArgs) => {
        const { host, facade, navigation } = await setupAsync(false, false, { renderTdee: true });
        const closed = new Subject<TdeeInsightDialogAction | undefined>();
        const dialogResult = firstValueFrom(closed);
        facade.openTdeeDetailsAsync.mockReturnValueOnce(dialogResult);
        const button = host.querySelector<HTMLButtonElement>('button.dashboard__tdee-action');
        expect(button?.getAttribute('aria-label')).toBe('TDEE_CARD.TITLE');
        button?.click();

        expect(facade.openTdeeDetailsAsync).toHaveBeenCalledOnce();
        for (const navigate of Object.values(navigation)) {
            expect(navigate).not.toHaveBeenCalled();
        }

        closed.next(type === undefined ? undefined : { type });
        closed.complete();
        await dialogResult;

        for (const [key, navigate] of Object.entries(navigation)) {
            if (key === method) {
                expect(navigate).toHaveBeenCalledExactlyOnceWith(...routeArgs);
            } else {
                expect(navigate).not.toHaveBeenCalled();
            }
        }
    });
});

describe('Dashboard content bounds', () => {
    it('uses the initial dashboard width when the browser cannot observe resizing', async () => {
        const measurements = vi
            .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
            .mockReturnValue(new DOMRect(0, 0, NARROW_DASHBOARD_WIDTH));
        vi.stubGlobal('ResizeObserver', undefined);
        onTestFinished(() => {
            measurements.mockRestore();
            vi.unstubAllGlobals();
        });

        const { fixture, host, layout } = await setupAsync();
        expect(host.querySelector('.dashboard')).not.toBeNull();
        expect(layout.updateViewportWidth).toHaveBeenCalledExactlyOnceWith(NARROW_DASHBOARD_WIDTH);
        fixture.destroy();
    });

    it('updates its layout for usable measurements and disconnects the observer on departure', async () => {
        const measurements = vi
            .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
            .mockReturnValue(new DOMRect(0, 0, DESKTOP_DASHBOARD_WIDTH));
        const observers: ObservedResizeObserver[] = [];
        class ObservedResizeObserver implements ResizeObserver {
            public readonly observe = vi.fn();
            public readonly unobserve = vi.fn();
            public readonly disconnect = vi.fn();

            public constructor(private readonly callback: ResizeObserverCallback) {
                observers.push(this);
            }

            public emit(entry: ResizeObserverEntry): void {
                this.callback([entry], this);
            }
        }
        vi.stubGlobal('ResizeObserver', ObservedResizeObserver);
        onTestFinished(() => {
            measurements.mockRestore();
            vi.unstubAllGlobals();
        });

        const { fixture, host, layout } = await setupAsync();
        const resize = observers.at(0);
        const dashboard = host.querySelector('.dashboard');
        if (resize === undefined || dashboard === null) {
            throw new Error('Missing Dashboard resize observer');
        }
        expect(resize.observe).toHaveBeenCalledExactlyOnceWith(dashboard);
        expect(layout.updateViewportWidth).toHaveBeenCalledExactlyOnceWith(DESKTOP_DASHBOARD_WIDTH);

        resize.emit(measurement(dashboard, 0));
        resize.emit(measurement(dashboard, NARROW_DASHBOARD_WIDTH));

        expect(layout.updateViewportWidth.mock.calls).toEqual([[DESKTOP_DASHBOARD_WIDTH], [NARROW_DASHBOARD_WIDTH]]);
        fixture.destroy();
        expect(resize.disconnect).toHaveBeenCalledOnce();
    });
});

function measurement(target: Element, width: number): ResizeObserverEntry {
    return {
        target,
        contentRect: new DOMRect(0, 0, width),
        borderBoxSize: [],
        contentBoxSize: [],
        devicePixelContentBoxSize: [],
    };
}

describe('Dashboard passkey offer placement', () => {
    it('waits for a candidate and a settled day without another onboarding hint', async () => {
        const { fixture, host, user, facade, layout, passkeyCandidate, activeTour } = await setupAsync();
        const selector = 'fd-dashboard-passkey-promotion';
        user.set(setupUser());
        passkeyCandidate.set({});
        fixture.detectChanges();
        expect(host.querySelector(selector)).toBeNull();
        user.set({ ...setupUser(), dashboardLayout: { setupHintDismissed: true } });
        facade.isLoading.set(true);
        fixture.detectChanges();
        expect(host.querySelector(selector)).toBeNull();
        facade.isLoading.set(false);
        activeTour.set({});
        fixture.detectChanges();
        expect(host.querySelector(selector)).toBeNull();
        activeTour.set(null);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(host.querySelector(`fd-dashboard-quick-add + ${selector} + .dashboard__grid`)).toBeInstanceOf(HTMLElement);
        layout.isEditingLayout.set(true);
        fixture.detectChanges();
        expect(host.querySelector(selector)).toBeNull();
        layout.isEditingLayout.set(false);
        passkeyCandidate.set(null);
        fixture.detectChanges();
        expect(host.querySelector(selector)).toBeNull();
    });
});

describe('Dashboard initial setup card', () => {
    it('offers profile setup and hides after an account-persisted dismissal', async () => {
        const { fixture, host, child, navigation, user } = await setupAsync();
        user.set(setupUser());
        fixture.detectChanges();
        expect(child('fd-dashboard-setup-card').properties['profileComplete']).toBe(false);
        child('fd-dashboard-setup-card').triggerEventHandler('primaryAction');
        expect(navigation.navigateToProfileAsync).toHaveBeenCalledOnce();
        child('fd-dashboard-setup-card').triggerEventHandler('goalsAction');
        expect(navigation.navigateToGoalsAsync).toHaveBeenCalledOnce();
        user.set({ ...setupUser(), dashboardLayout: { setupHintDismissed: true } });
        fixture.detectChanges();
        expect(host.querySelector('fd-dashboard-setup-card')?.parentElement?.hasAttribute('hidden')).toBe(true);
    });

    it('links directly to weight when the profile is complete, then hides after a weight entry', async () => {
        const { fixture, host, child, navigation, user, facade } = await setupAsync();
        user.set({ ...setupUser(), birthDate: calendarDate('1990-01-01'), heightCm: 180, gender: 'M' });
        fixture.detectChanges();
        expect(child('fd-dashboard-setup-card').properties['profileComplete']).toBe(true);
        child('fd-dashboard-setup-card').triggerEventHandler('primaryAction');
        expect(navigation.navigateToWeightHistoryAsync).toHaveBeenCalledOnce();
        facade.snapshot.set({ dailyGoal: 2000, meals: { total: 0 }, weight: { latest: { weightKg: 80 } } });
        fixture.detectChanges();
        expect(host.querySelector('fd-dashboard-setup-card')?.parentElement?.hasAttribute('hidden')).toBe(true);
    });

    it('does not show setup while loading, viewing history, or editing layout', async () => {
        const { fixture, host, user, facade, layout } = await setupAsync();
        user.set(setupUser());
        facade.hasSnapshot.set(false);
        fixture.detectChanges();
        expect(host.querySelector('fd-dashboard-setup-card')?.parentElement?.hasAttribute('hidden')).toBe(true);
        facade.hasSnapshot.set(true);
        facade.isTodaySelected.set(false);
        fixture.detectChanges();
        expect(host.querySelector('fd-dashboard-setup-card')?.parentElement?.hasAttribute('hidden')).toBe(true);
        facade.isTodaySelected.set(true);
        layout.isEditingLayout.set(true);
        fixture.detectChanges();
        expect(host.querySelector('fd-dashboard-setup-card')?.parentElement?.hasAttribute('hidden')).toBe(true);
    });
});

function setupUser(): User {
    return {
        id: entityId<'user'>('setup-user'),
        email: null,
        hasPassword: true,
        isActive: true,
        isEmailConfirmed: true,
        pushNotificationsEnabled: false,
        fastingPushNotificationsEnabled: false,
        socialPushNotificationsEnabled: false,
        fastingCheckInReminderHours: 8,
        fastingCheckInFollowUpReminderHours: 2,
    };
}

class DashboardTestState {
    public readonly passkeyCandidate = signal<object | null>(null);
    public readonly activeTour = signal<object | null>(null);
    public readonly user = signal<User | null>(null);
    public readonly facade = {
        selectedDate: signal(new Date()),
        isTodaySelected: signal(true),
        snapshot: signal<{
            dailyGoal: number;
            meals: { total: number; items?: Meal[] };
            weight?: { latest: { weightKg: number } | null };
        } | null>({
            dailyGoal: 2000,
            meals: { total: 0 },
        }),
        isLoading: signal(false),
        loadError: signal<string | null>(null),
        hasSnapshot: signal(true),
        meals: signal([]),
        weeklyConsumed: signal(0),
        weeklyCalories: signal([]),
        nutritionInsight: signal(null),
        hydration: signal({ totalMl: 500, goalMl: 2000 }),
        lastHydrationUndo: signal(null),
        dailyAdvice: signal(null),
        isHydrationLoading: signal(false),
        isWeightTrendLoading: signal(false),
        latestWeightDate: signal(null),
        latestWaistDate: signal(null),
        isWaistTrendLoading: signal(false),
        isAdviceLoading: signal(false),
        cycle: signal(null),
        cycleHidden: signal(false),
        isCycleLoading: signal(false),
        tdeeInsight: signal(null),
        isApplyingTdeeGoal: signal(false),
        weightTrend: { weightTrendCurrent: signal(null), weightTrendChange: signal(null), weightTrendSeries: signal([]) },
        waistTrend: { waistTrendCurrent: signal(null), waistTrendChange: signal(null), waistTrendSeries: signal([]) },
        desiredWeightKg: signal(null),
        desiredWaistCm: signal(null),
        nutrientBars: signal([]),
        mealRingData: signal({ dailyGoal: 2000, dailyConsumed: 0, weeklyConsumed: 0, weeklyGoal: 14000, nutrientBars: [] }),
        mealPreviewEntries: signal([]),
        placeholderIcon: signal(''),
        placeholderLabel: signal(''),
        fastingIsActive: signal(false),
        currentFastingSession: signal<FastingSession | null>(null),
        favoriteLoadingIds: signal(new Set<string>()),
        initialize: vi.fn(),
        setSelectedDate: vi.fn(),
        openMealDetailsAsync: vi.fn(),
        toggleMealFavorite: vi.fn(),
        addHydration: vi.fn(),
        undoHydration: vi.fn(),
        applyTdeeGoal: vi.fn(),
        openTdeeDetailsAsync: vi.fn<DashboardFacade['openTdeeDetailsAsync']>().mockResolvedValue(undefined),
        reload: vi.fn(),
    };
    public readonly layout = {
        isEditingLayout: signal(false),
        isSaving: signal(false),
        saveFailed: signal(false),
        hasLayoutChanges: signal(false),
        visibleBlocks: signal(['summary', 'meals', 'hydration', 'tdee']),
        hasAsideBlocks: signal(true),
        shouldRenderBlock: vi.fn(() => true),
        isBlockVisible: vi.fn(() => true),
        canToggleBlock: vi.fn(() => true),
        toggleBlock: vi.fn(),
        saveAsync: vi.fn(),
        discard: vi.fn(),
        openSettings: vi.fn(),
        updateViewportWidth: vi.fn(),
    };
    public readonly viewport = { isMobile: signal(false) };
    public readonly navigation = {
        navigateToFastingAsync: vi.fn(),
        navigateToGoalsAsync: vi.fn(),
        navigateToMealAddAsync: vi.fn(),
        navigateToMealListAsync: vi.fn(),
        navigateToWeightHistoryAsync: vi.fn(),
        navigateToCycleTrackingAsync: vi.fn(),
        navigateToProfileAsync: vi.fn(),
    };
    public readonly unsaved = { register: vi.fn<(handler: unknown) => void>(), clear: vi.fn() };
}

async function setupAsync(fasting = false, initiallyLoading = false, options?: { renderTdee?: boolean }): Promise<DashboardTestContext> {
    const { facade, layout, viewport, navigation, unsaved, user, passkeyCandidate, activeTour } = new DashboardTestState();
    const dialog = { open: vi.fn() };
    facade.isLoading.set(initiallyLoading);
    facade.hasSnapshot.set(!initiallyLoading);
    facade.fastingIsActive.set(fasting);
    facade.currentFastingSession.set(fasting ? activeFast() : null);
    await TestBed.configureTestingModule({
        imports: [DashboardComponent],
        providers: [
            { provide: UserFacade, useValue: { user, getInfoSilently: vi.fn().mockReturnValue(of(null)) } },
            provideRouter([]),
            provideTranslateTesting({ lang: 'en', fallbackLang: 'en' }),
            { provide: NavigationService, useValue: navigation },
            { provide: UnsavedChangesService, useValue: unsaved },
            { provide: ViewportService, useValue: viewport },
            { provide: ThemeService, useValue: {} },
            { provide: FdUiDialogService, useValue: dialog },
            { provide: FdTourService, useValue: { start: vi.fn(), activeTour } },
            { provide: PasskeyOfferService, useValue: { candidate: passkeyCandidate } },
            { provide: LocalizedTourDefinitionService, useValue: {} },
        ],
    })
        .overrideComponent(DashboardComponent, {
            set: {
                imports: [
                    NgTemplateOutlet,
                    TranslatePipe,
                    FdUiPreventUnloadDirective,
                    ...(options?.renderTdee === true ? [DashboardTdeeBlockComponent] : []),
                ],
                schemas: [NO_ERRORS_SCHEMA],
                providers: [
                    { provide: UserFacade, useValue: { user, getInfoSilently: vi.fn().mockReturnValue(of(null)) } },
                    { provide: DashboardFacade, useValue: facade },
                    { provide: DashboardLayoutService, useValue: layout },
                    { provide: DashboardSetupFacade, useValue: { isSaving: signal(false) } },
                    {
                        provide: AiMealCreateFacade,
                        useValue: { isSaving: signal(false), clearToken: signal(0), createFromAiResult: vi.fn(() => of(null)) },
                    },
                ],
            },
        })
        .compileComponents();
    const fixture = TestBed.createComponent(DashboardComponent);
    const router = { navigate: vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true) };
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const child = (selector: string): DebugElement => {
        const element = fixture.debugElement.query(By.css(selector));
        expect(element, `Missing rendered child ${selector}`).not.toBeNull();
        return element;
    };
    return { fixture, facade, layout, viewport, navigation, unsaved, host, child, router, user, dialog, passkeyCandidate, activeTour };
}

function activeFast(): FastingSession {
    return {
        id: entityId<'fasting-session'>('fast-1'),
        startedAtUtc: utcInstant(new Date(Date.now() - ONE_HOUR_MS).toISOString()),
        endedAtUtc: null,
        initialPlannedDurationHours: 24,
        addedDurationHours: 0,
        durationRevision: 0,
        plannedDurationHours: 24,
        protocol: 'Fast24',
        planType: 'Extended',
        occurrenceKind: 'FastingWindow',
        cyclicFastDays: null,
        cyclicEatDays: null,
        cyclicEatDayFastHours: null,
        cyclicEatDayEatingWindowHours: null,
        cyclicPhaseDayNumber: null,
        cyclicPhaseDayTotal: null,
        isCompleted: false,
        status: 'Active',
        notes: null,
        checkInAtUtc: null,
        hungerLevel: null,
        energyLevel: null,
        moodLevel: null,
        symptoms: [],
        checkInNotes: null,
        checkIns: [],
    };
}

type DashboardTestContext = {
    passkeyCandidate: DashboardTestState['passkeyCandidate'];
    activeTour: DashboardTestState['activeTour'];
    dialog: { open: ReturnType<typeof vi.fn> };
    user: DashboardTestState['user'];
    fixture: ComponentFixture<DashboardComponent>;
    facade: DashboardTestState['facade'];
    layout: DashboardTestState['layout'];
    viewport: DashboardTestState['viewport'];
    navigation: DashboardTestState['navigation'];
    unsaved: DashboardTestState['unsaved'];
    host: HTMLElement;
    child: (selector: string) => DebugElement;
    router: { navigate: MockInstance<Router['navigate']> };
};

describe('Dashboard inline day summary', () => {
    it('passes the selected calendar day and its full timeline to the summary independently of the preview list', async () => {
        const { fixture, facade, child } = await setupAsync();
        const selected = new Date('2026-10-28T00:00:00');
        const breakfast = nutritionMealFixture({ date: new Date('2026-10-28T08:15:00').toISOString() });
        facade.selectedDate.set(selected);
        facade.snapshot.set({ dailyGoal: CALORIE_TARGET, meals: { total: 1, items: [breakfast] } });
        fixture.detectChanges();
        expect(facade.mealPreviewEntries()).toEqual([]);
        expect(child('fd-dashboard-summary-block').properties['data']).toMatchObject({
            dayKey: '2026-10-28',
            mealCount: 1,
            meals: [{ time: '08:15', calories: breakfast.totalCalories, icon: 'sun' }],
        });
    });

    it('locks inline controls while arranging the dashboard', async () => {
        const { fixture, child, layout } = await setupAsync();
        layout.isEditingLayout.set(true);
        fixture.detectChanges();
        expect(child('fd-dashboard-summary-block').properties['isEditingLayout']).toBe(true);
    });
});
