import { registerLocaleData } from '@angular/common';
import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import localeRu from '@angular/common/locales/ru';
import { ChangeDetectionStrategy, Component, getDebugNode, type Provider, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router, type Routes, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { FdUiToastHostComponent } from 'fd-ui-kit/toast/fd-ui-toast-host';
import { firstValueFrom, type Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, describe, expect, it, type Mock, onTestFinished, vi } from 'vitest';

import { environment } from '../../../environments/environment';
import { nutritionMealFixture } from '../../../testing/nutrition-details.fixtures';
import { requiredItem } from '../../../testing/required-item';
import { provideTranslateTesting } from '../../../testing/translate-testing.module';
import type { AiInputBarResult } from '../../components/shared/ai-input-bar/ai-input-bar.types';
import { NutritionWeeklyTrendCardComponent } from '../../components/shared/nutrition-weekly-trend-card/nutrition-weekly-trend-card';
import { AuthService } from '../../services/auth.service';
import type { HydrationEntryHttpResponse } from '../../shared/api/sdk/generated/model/hydration-entry-http-response';
import type { MealHttpResponse } from '../../shared/api/sdk/generated/model/meal-http-response';
import { UserService } from '../../shared/api/user.service';
import { DEVELOPMENT_SCREENS, type DevelopmentScreen } from '../../shared/development/development-tools';
import { AiMealInputDraftService } from '../../shared/forms/ai-meal-input-draft.service';
import { editorUnsavedChangesGuard } from '../../shared/forms/editor-unsaved-changes.guard';
import { LocalizationService } from '../../shared/i18n/localization.service';
import type { DashboardSnapshot } from '../../shared/models/dashboard.data';
import type { GoalsResponse } from '../../shared/models/goals.data';
import type { Meal } from '../../shared/models/meal.data';
import { calendarDate, utcInstant } from '../../shared/models/semantics/date-value';
import { entityId } from '../../shared/models/semantics/entity-id';
import type { DashboardLayoutSettings, User } from '../../shared/models/user.data';
import { ViewportService } from '../../shared/platform/viewport.service';
import { PrivacyConsentFacade } from '../../shared/privacy/privacy-consent.facade';
import { CALORIE_GOAL_ACTIONS, type CalorieGoalActions } from '../goals/contracts/calorie-goal-actions';
import { HydrationService } from '../hydration/api/hydration.service';
import { HYDRATION_ACTIONS } from '../hydration/contracts/hydration-actions';
import { AiMealCreateFacade } from '../meals/contracts/ai-meal-create';
import { FAVORITE_MEAL_ACTIONS, MEAL_ACTIONS } from '../meals/contracts/meal-actions';
import { DashboardService } from './api/dashboard.service';
import dashboardRoutes from './dashboard.routes';
import { DashboardMeasurementFacade } from './lib/dashboard-measurement.facade';
import { DashboardMeasurementOrigin } from './lib/dashboard-measurement-origin';
import { DashboardComponent } from './pages/dashboard';
import { DashboardQuickAddComponent } from './pages/dashboard-sections/dashboard-quick-add/dashboard-quick-add';

@Component({ template: '<h1>Another page</h1>', changeDetection: ChangeDetectionStrategy.OnPush })
class OtherPageComponent {
    public readonly canLeaveAsync = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
}

registerLocaleData(localeRu);

const DASHBOARD_TEST_ROUTES: Routes = [
    { path: 'dashboard', children: dashboardRoutes },
    { path: 'other', component: OtherPageComponent },
    { path: 'fasting', component: OtherPageComponent },
    { path: 'goals', component: OtherPageComponent },
    { path: 'cycle-tracking', component: OtherPageComponent },
    { path: 'meals/add', component: OtherPageComponent },
    { path: 'weight-history', component: OtherPageComponent },
];
const DASHBOARD_DATE = '2026-05-18';
const DASHBOARD_URL = `/dashboard?date=${DASHBOARD_DATE}`;
const OTHER_URL = '/other';
const BASE_LAYOUT: DashboardLayoutSettings = {
    web: ['summary', 'meals', 'fasting', 'hydration'],
    mobile: ['summary', 'meals', 'hydration'],
};
const HIDDEN_HYDRATION: DashboardLayoutSettings = { web: ['summary', 'meals', 'fasting'], mobile: BASE_LAYOUT.mobile };
const HYDRATION_TILE = '[data-tour-id="dashboard-hydration"]';
const HYDRATION_HISTORY = `${HYDRATION_TILE} fd-hydration-history`;
const EDIT_ACTION = 'DASHBOARD.ACTIONS.OPEN_SETTINGS';
const DIALOG_SELECTOR = 'fd-unsaved-changes-dialog';
const SUMMARY = 'fd-day-nutrition-summary';
const CALORIES = `${SUMMARY} .day-summary__calories`;
const INLINE_DETAILS = 'fd-day-summary-details';
const CURRENT_MEAL = 'fd-day-summary-pulse .meal-heading';

type DashboardFixture = {
    harness: RouterTestingHarness;
    router: Router;
    updateLayout: Mock<UserService['updateDashboardLayout']>;
    updateGoal: Mock<CalorieGoalActions['updateGoals']>;
    readSnapshot: Mock<DashboardService['getSnapshot']>;
    refreshSnapshot: Mock<DashboardService['getSnapshotSilentlyStrict']>;
    readAccount: Mock<UserService['getInfoSilently']>;
    createAiMeal: Mock<AiMealCreateFacade['createFromAiResult']>;
    developmentScreens: Map<string, DevelopmentScreen>;
    dialogs: FdUiDialogService;
};

afterEach(() => {
    TestBed.inject(FdUiDialogService).closeAll();
    vi.unstubAllGlobals();
});

type DashboardFixtureOptions = {
    startUrl?: string;
    initialRead?: Observable<DashboardSnapshot | null>;
    realMealComposer?: boolean;
    realHydration?: boolean;
};

async function renderDashboardAsync(
    initialSnapshot: DashboardSnapshot | null = makeSnapshot(),
    cachedAccount: User | null = null,
    options: DashboardFixtureOptions = {},
): Promise<DashboardFixture> {
    vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({ matches: false })),
    );
    const updateLayout = vi.fn<UserService['updateDashboardLayout']>();
    const updateGoal = vi.fn<CalorieGoalActions['updateGoals']>().mockReturnValue(of(null));
    const readSnapshot = vi.fn<DashboardService['getSnapshot']>().mockReturnValue(options.initialRead ?? of(initialSnapshot));
    const refreshSnapshot = vi.fn<DashboardService['getSnapshotSilentlyStrict']>().mockReturnValue(of(initialSnapshot ?? makeSnapshot()));
    const readAccount = vi.fn<UserService['getInfoSilently']>().mockReturnValue(of(null));
    const createAiMeal = vi.fn<AiMealCreateFacade['createFromAiResult']>().mockReturnValue(of(null));
    const developmentScreens = new Map<string, DevelopmentScreen>();
    const testingModule = TestBed.configureTestingModule({
        imports: [DashboardComponent],
        providers: [
            provideRouter(DASHBOARD_TEST_ROUTES, withComponentInputBinding()),
            provideTranslateTesting(),
            provideHttpClient(),
            provideHttpClientTesting(),
            ...dashboardBoundaryProviders(options.realMealComposer, initialSnapshot?.meals.items),
            ...(options.realHydration === true ? [{ provide: HYDRATION_ACTIONS, useExisting: HydrationService }] : []),
            { provide: CALORIE_GOAL_ACTIONS, useValue: { updateGoals: updateGoal } },
            {
                provide: DEVELOPMENT_SCREENS,
                useValue: {
                    attach: (screen: DevelopmentScreen): (() => void) => {
                        developmentScreens.set(screen.kind, screen);
                        return (): void => {
                            developmentScreens.delete(screen.kind);
                        };
                    },
                },
            },
            {
                provide: DashboardService,
                useValue: { getSnapshot: readSnapshot, getSnapshotSilentlyStrict: refreshSnapshot },
            },
            {
                provide: UserService,
                useValue: {
                    user: signal(cachedAccount),
                    updateDashboardLayout: updateLayout,
                    getInfoSilently: readAccount,
                },
            },
        ],
    });
    if (options.realMealComposer === true) {
        testingModule.overrideProvider(PrivacyConsentFacade, {
            useValue: { ensureHealthConsentAsync: vi.fn<PrivacyConsentFacade['ensureHealthConsentAsync']>().mockResolvedValue(true) },
        });
    } else {
        testingModule.overrideProvider(AiMealCreateFacade, {
            useValue: { isSaving: signal(false), clearToken: signal(0), createFromAiResult: createAiMeal },
        });
    }
    // Resolve deferred dashboard dependencies before applying component-scoped test providers.
    await testingModule.compileComponents();
    const translate = TestBed.inject(TranslateService);
    translate.setFallbackLang('en');
    translate.use('en');
    const harness = await RouterTestingHarness.create(options.startUrl ?? DASHBOARD_URL);
    return {
        harness,
        router: TestBed.inject(Router),
        updateLayout,
        updateGoal,
        readSnapshot,
        refreshSnapshot,
        readAccount,
        createAiMeal,
        developmentScreens,
        dialogs: TestBed.inject(FdUiDialogService),
    };
}

function dashboardBoundaryProviders(isPremium = false, meals: Meal[] = []): Provider[] {
    return [
        { provide: MEAL_ACTIONS, useValue: { getById: (id: string) => of(meals.find(meal => meal.id === id) ?? null) } },
        { provide: FAVORITE_MEAL_ACTIONS, useValue: {} },
        { provide: HYDRATION_ACTIONS, useValue: {} },
        { provide: AuthService, useValue: { isAuthenticated: signal(true), isPremium: signal(isPremium), getUserId: (): null => null } },
        { provide: LocalizationService, useValue: { getCurrentLanguage: (): string => 'en' } },
        { provide: ViewportService, useValue: { isMobile: signal(false) } },
    ];
}

function makeSnapshot(): DashboardSnapshot {
    return {
        date: DASHBOARD_DATE,
        dateTo: DASHBOARD_DATE,
        dailyGoal: 2100,
        weeklyCalorieGoal: 14700,
        statistics: { totalCalories: 1200, averageProteins: 80, averageFats: 40, averageCarbs: 100, averageFiber: 10 },
        meals: { items: [], total: 0 },
        hydration: { dateUtc: calendarDate(DASHBOARD_DATE), totalMl: 500, goalMl: 2000 },
        weeklyCalories: [],
        weight: { latest: null, previous: null, desiredWeightKg: null },
        waist: { latest: null, previous: null, desiredWaistCm: null },
        weightTrend: [],
        waistTrend: [],
        advice: null,
        dashboardLayout: BASE_LAYOUT,
    };
}

function dashboardScreen(developmentScreens: Map<string, DevelopmentScreen>): DevelopmentScreen & {
    setFiltersAsync: NonNullable<DevelopmentScreen['setFiltersAsync']>;
} {
    const screen = developmentScreens.get('dashboard');
    if (screen?.setFiltersAsync === undefined) {
        throw new Error('Expected the dashboard to register its date filter');
    }
    return { ...screen, setFiltersAsync: screen.setFiltersAsync };
}

describe('Dashboard once a first weight measurement has been recorded', () => {
    it('opens the existing measurement for the dashboard day in place without drawing a trend yet', async () => {
        const snapshot = makeSnapshot();
        const date = calendarDate(DASHBOARD_DATE);
        const firstWeightKg = 76.5;
        const { harness, router } = await renderDashboardAsync({
            ...snapshot,
            dashboardLayout: {
                web: ['summary', 'weight'],
                mobile: ['summary', 'weight'],
            },
            weight: { ...snapshot.weight, latest: { date, weightKg: firstWeightKg } },
            weightTrend: [{ startDate: date, endDate: date, averageWeightKg: firstWeightKg }],
        });
        const card = element(harness, 'fd-weight-trend-card.dashboard__card--weight-trend');
        expect(card.querySelector('.weight-trend-card__value')?.textContent.trim()).toBe(String(firstWeightKg));
        expect(card.querySelector('.weight-trend-card__sparse')?.textContent).toContain('WEIGHT_TREND_CARD.FIRST_MEASUREMENT');
        expect(card.querySelector('fd-ui-line-chart')).toBeNull();
        expect(card.querySelector('.weight-trend-card__delta')).toBeNull();

        const addMeasurement = element(harness, 'fd-weight-trend-card.dashboard__card--weight-trend .weight-trend-card__action button');
        expect(addMeasurement.getAttribute('aria-label')).toBe('WEIGHT_TREND_CARD.EDIT_WEIGHT');
        const history = vi
            .spyOn(DashboardMeasurementFacade.prototype, 'historyAsync')
            .mockResolvedValue([{ kind: 'weight', id: entityId<'weight-entry'>('first'), date, revision: '1', value: firstWeightKg }]);
        try {
            const before = router.url;
            addMeasurement.click();
            harness.detectChanges();
            await harness.fixture.whenStable();
            harness.detectChanges();
            expect(history).toHaveBeenCalledWith('weight', DASHBOARD_DATE);
            expect(card.querySelector<HTMLInputElement>('.measurement-entry input')?.value).toBe(String(firstWeightKg));
            expect(router.url).toBe(before);
        } finally {
            history.mockRestore();
        }
    });
});

function useDashboardDay(): void {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${DASHBOARD_DATE}T12:00:00`));
    onTestFinished(() => {
        vi.useRealTimers();
    });
}

function savedUser(): User {
    return {
        id: entityId<'user'>('layout-user'),
        email: 'layout@example.com',
        isActive: true,
        isEmailConfirmed: true,
        hasPassword: true,
        pushNotificationsEnabled: false,
        fastingPushNotificationsEnabled: true,
        socialPushNotificationsEnabled: true,
        fastingCheckInReminderHours: 12,
        fastingCheckInFollowUpReminderHours: 20,
        dashboardLayout: HIDDEN_HYDRATION,
    };
}

function element(harness: RouterTestingHarness, selector: string): HTMLElement {
    const found = harness.routeNativeElement?.querySelector<HTMLElement>(selector);
    if (found === null || found === undefined) {
        throw new Error(`Expected Dashboard element ${selector}`);
    }
    return found;
}

function button(root: ParentNode, label: string): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll('button')).find(
        candidate => candidate.getAttribute('aria-label') === label || candidate.textContent.trim() === label,
    );
    if (found === undefined) {
        throw new Error(`Expected Dashboard action ${label}`);
    }
    return found;
}

function redraw(harness: RouterTestingHarness): void {
    TestBed.tick();
    harness.detectChanges();
}

function hideHydration(harness: RouterTestingHarness): void {
    button(element(harness, '.dashboard'), EDIT_ACTION).click();
    redraw(harness);
    element(harness, HYDRATION_TILE).dispatchEvent(new KeyboardEvent('keydown', { key: ' ', cancelable: true, bubbles: true }));
    redraw(harness);
}

async function chooseDepartureAsync(harness: RouterTestingHarness, label: string): Promise<void> {
    await vi.waitFor(() => {
        redraw(harness);
        expect(document.querySelector(DIALOG_SELECTOR)).not.toBeNull();
    });
    const dialog = document.querySelector(DIALOG_SELECTOR);
    if (dialog === null) {
        throw new Error('Expected the route guard dialog');
    }
    button(dialog, label).click();
    redraw(harness);
}

describe('Dashboard native layout editing', () => {
    it('retains a keyboard-edited layout through a failed save and retries while keeping the normal cards locked', async () => {
        const { harness, updateLayout } = await renderDashboardAsync();
        const pending = new Subject<User | null>();
        updateLayout.mockReturnValueOnce(pending).mockReturnValueOnce(of(savedUser()));
        const dashboard = element(harness, '.dashboard');
        expect(element(harness, HYDRATION_TILE).querySelector('fd-hydration-card')).not.toBeNull();

        hideHydration(harness);
        const edit = button(element(harness, 'fd-page-header'), 'DASHBOARD.SETTINGS.SAVE');
        expect(edit.getAttribute('aria-pressed')).toBe('true');
        expect(element(harness, HYDRATION_TILE).getAttribute('aria-pressed')).toBe('false');
        expect(element(harness, HYDRATION_TILE).querySelector('[inert]')).not.toBeNull();
        button(dashboard, 'DASHBOARD.SETTINGS.SAVE').click();
        redraw(harness);
        expect(updateLayout).toHaveBeenCalledExactlyOnceWith(HIDDEN_HYDRATION);
        expect(edit.disabled).toBe(true);
        expect(element(harness, HYDRATION_TILE).getAttribute('aria-disabled')).toBe('true');
        pending.error(new Error('Layout unavailable'));
        await vi.waitFor(() => {
            redraw(harness);
            expect(button(dashboard, 'DASHBOARD.SETTINGS.SAVE').disabled).toBe(false);
        });

        expect(dashboard.textContent).toContain('DASHBOARD.SETTINGS.SAVE_ERROR');
        expect(element(harness, HYDRATION_TILE).getAttribute('aria-pressed')).toBe('false');
        button(dashboard, 'DASHBOARD.SETTINGS.SAVE').click();
        await vi.waitFor(() => {
            redraw(harness);
            expect(updateLayout).toHaveBeenCalledTimes(2);
            expect(button(dashboard, EDIT_ACTION).getAttribute('aria-pressed')).toBe('false');
        });
        expect(updateLayout.mock.calls.map(call => call[0])).toEqual([HIDDEN_HYDRATION, HIDDEN_HYDRATION]);
        expect(dashboard.querySelector(HYDRATION_TILE)).toBeNull();
        expect(dashboard.textContent).not.toContain('DASHBOARD.SETTINGS.SAVE_ERROR');
    });

    it('finishes an unchanged layout without writing and restores the historical dashboard controls', async () => {
        const { harness, updateLayout } = await renderDashboardAsync();
        const dashboard = element(harness, '.dashboard');
        const edit = button(dashboard, EDIT_ACTION);
        edit.click();
        redraw(harness);
        expect(edit.getAttribute('aria-pressed')).toBe('true');
        expect(dashboard.querySelector('.dashboard__block--fasting[role="button"]')).not.toBeNull();
        edit.click();
        redraw(harness);

        expect(updateLayout).not.toHaveBeenCalled();
        expect(edit.getAttribute('aria-pressed')).toBe('false');
        expect(dashboard.querySelector('.dashboard__block--fasting')).toBeNull();
        expect(element(harness, HYDRATION_TILE).querySelector('[inert]')).toBeNull();
    });
});

it('toggles fasting by keyboard in edit mode and navigates only from the plan in normal mode', async () => {
    const durationHours = 16;
    const snapshot: DashboardSnapshot = {
        ...makeSnapshot(),
        currentFastingSession: {
            id: entityId<'fasting-session'>('dashboard-active-fast'),
            startedAtUtc: utcInstant(new Date().toISOString()),
            endedAtUtc: null,
            initialPlannedDurationHours: durationHours,
            addedDurationHours: 0,
            durationRevision: 0,
            plannedDurationHours: durationHours,
            protocol: 'Fast16Eat8',
            planType: 'Intermittent',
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
        },
    };
    const { harness, router, updateLayout } = await renderDashboardAsync(
        snapshot,
        { ...savedUser(), dashboardLayout: { ...BASE_LAYOUT, mobile: BASE_LAYOUT.web } },
        { startUrl: '/dashboard' },
    );
    const fasting = (): HTMLElement => element(harness, '.dashboard__block--fasting');
    const dashboard = element(harness, '.dashboard');
    const edit = button(dashboard, EDIT_ACTION);
    expect(fasting().getAttribute('role')).toBeNull();
    expect(element(harness, '.dashboard-fasting-card-shell').getAttribute('aria-label')).toBe('FASTING.TITLE');

    edit.click();
    redraw(harness);
    expect(fasting().getAttribute('role')).toBe('button');
    expect(fasting().getAttribute('aria-pressed')).toBe('true');
    fasting().focus();
    expect(document.activeElement).toBe(fasting());
    fasting().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, bubbles: true }));
    redraw(harness);
    expect(fasting().getAttribute('aria-pressed')).toBe('false');
    expect(router.url).toBe('/dashboard');

    fasting().dispatchEvent(new KeyboardEvent('keydown', { key: ' ', cancelable: true, bubbles: true }));
    redraw(harness);
    expect(fasting().getAttribute('aria-pressed')).toBe('true');
    edit.click();
    redraw(harness);
    expect(updateLayout).not.toHaveBeenCalled();
    expect(fasting().getAttribute('aria-pressed')).toBeNull();

    expect(fasting().getAttribute('role')).toBeNull();
    element(harness, '.dashboard-fasting-card__timer').click();
    redraw(harness);
    expect(router.url).toBe('/dashboard');
    element(harness, '.dashboard-fasting-card__plan').click();
    redraw(harness);
    expect(router.url).toBe('/dashboard');
    element(harness, 'fd-fasting-plan footer button').click();
    await vi.waitFor(() => {
        expect(router.url).toBe('/fasting');
    });
});

it('runs decorative motion only while the dashboard is visible and its window has focus', async () => {
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    onTestFinished(() => {
        focus.mockRestore();
        visibility.mockRestore();
    });
    const { harness } = await renderDashboardAsync();
    const motion = (): string | undefined => {
        redraw(harness);
        return harness.routeNativeElement?.style.getPropertyValue('--dashboard-motion-state');
    };

    expect(motion()).toBe('paused');
    focus.mockReturnValue(true);
    window.dispatchEvent(new Event('focus'));
    expect(motion()).toBe('running');

    focus.mockReturnValue(false);
    window.dispatchEvent(new Event('blur'));
    expect(motion()).toBe('paused');
    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    focus.mockReturnValue(true);
    window.dispatchEvent(new Event('focus'));
    expect(motion()).toBe('paused');
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(motion()).toBe('running');
});

describe('Dashboard layout initialization', () => {
    it('keeps the first customized layout visible when the save response omits the saved layout', async () => {
        const { harness, updateLayout } = await renderDashboardAsync({ ...makeSnapshot(), dashboardLayout: null });
        updateLayout.mockReturnValueOnce(of({ ...savedUser(), dashboardLayout: null }));
        const dashboard = element(harness, '.dashboard');
        expect(dashboard.querySelector('fd-nutrition-weekly-trend-card')).not.toBeNull();
        expect(dashboard.querySelector(HYDRATION_TILE)).not.toBeNull();
        expect(dashboard.querySelector('[data-tour-id="dashboard-summary"]')).not.toBeNull();

        const edit = button(dashboard, EDIT_ACTION);
        edit.click();
        redraw(harness);
        const nutrition = element(harness, '[role="button"][aria-label="NUTRITION_TREND.TITLE"]');
        expect(nutrition.getAttribute('aria-pressed')).toBe('true');
        nutrition.click();
        redraw(harness);
        expect(nutrition.getAttribute('aria-pressed')).toBe('false');

        button(dashboard, 'DASHBOARD.SETTINGS.SAVE').click();
        await vi.waitFor(() => {
            redraw(harness);
            expect(edit.getAttribute('aria-pressed')).toBe('false');
        });

        expect(updateLayout).toHaveBeenCalledOnce();
        const savedLayout = updateLayout.mock.lastCall?.[0];
        expect(savedLayout?.web).toEqual(expect.arrayContaining(['summary', 'meals', 'hydration', 'nutrition-hidden']));
        expect(savedLayout?.mobile).toEqual(expect.arrayContaining(['summary', 'meals', 'hydration']));
        expect(savedLayout?.mobile).not.toContain('nutrition-hidden');
        expect(dashboard.querySelector('fd-nutrition-weekly-trend-card')).toBeNull();
        expect(dashboard.querySelector(HYDRATION_TILE)).not.toBeNull();
    });

    it('keeps editing clean when the saved layout arrives after the settings button was opened', async () => {
        const pending = new Subject<DashboardSnapshot>();
        const { harness, updateLayout } = await renderDashboardAsync(makeSnapshot(), null, { initialRead: pending });
        const dashboard = element(harness, '.dashboard');
        const edit = button(dashboard, EDIT_ACTION);
        edit.click();
        redraw(harness);
        expect(edit.getAttribute('aria-pressed')).toBe('true');

        pending.next(makeSnapshot());
        pending.complete();
        redraw(harness);
        expect(element(harness, HYDRATION_TILE).getAttribute('aria-pressed')).toBe('true');
        expect(dashboard.textContent).not.toContain('DASHBOARD.SETTINGS.SAVE');

        edit.click();
        redraw(harness);
        expect(edit.getAttribute('aria-pressed')).toBe('false');
        expect(updateLayout).not.toHaveBeenCalled();
        expect(element(harness, HYDRATION_TILE).querySelector('fd-hydration-card')).not.toBeNull();
    });

    it.each(['empty', 'error'] as const)('restores saved widget visibility after an initial %s response and Retry', async failure => {
        const failedRead = failure === 'empty' ? of(null) : throwError(() => new Error('Dashboard temporarily unavailable'));
        const snapshot = { ...makeSnapshot(), dashboardLayout: HIDDEN_HYDRATION };
        const { harness, readSnapshot, updateLayout } = await renderDashboardAsync(snapshot, null, { initialRead: failedRead });
        const dashboard = element(harness, '.dashboard');
        expect(dashboard.textContent).toContain('DASHBOARD.LOAD_ERROR');
        expect(dashboard.querySelector('fd-page-skeleton')).toBeNull();

        readSnapshot.mockReturnValueOnce(of(snapshot));
        button(dashboard, 'ERRORS.RETRY').click();
        redraw(harness);
        expect(dashboard.textContent).not.toContain('DASHBOARD.LOAD_ERROR');
        expect(dashboard.querySelector('[data-tour-id="dashboard-summary"]')).not.toBeNull();
        expect(dashboard.querySelector(HYDRATION_TILE)).toBeNull();
        expect(readSnapshot).toHaveBeenCalledTimes(2);
        expect(updateLayout).not.toHaveBeenCalled();
    });
});

describe('Dashboard setup and layout write ownership', () => {
    it('waits for setup dismissal before editing and keeps dismissal unavailable during layout save', async () => {
        useDashboardDay();
        const account: User = {
            ...savedUser(),
            birthDate: calendarDate('1990-03-04'),
            gender: 'M',
            dashboardLayout: BASE_LAYOUT,
        };
        const { harness, updateLayout } = await renderDashboardAsync(makeSnapshot(), account);
        const dismissRequest = new Subject<User | null>();
        const layoutRequest = new Subject<User | null>();
        updateLayout.mockReturnValueOnce(dismissRequest).mockReturnValueOnce(layoutRequest);
        const dashboard = element(harness, '.dashboard');
        const error = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        const setupCard = element(harness, 'fd-dashboard-setup-card');
        const dismiss = button(setupCard, 'DASHBOARD.INITIAL_SETUP.DISMISS');
        const edit = button(dashboard, EDIT_ACTION);
        expect(dashboard.querySelector('fd-dashboard-setup-card')).toBeInstanceOf(HTMLElement);
        const start = setupCard.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]');
        expect(start).toBeInstanceOf(HTMLButtonElement);
        expect(start?.textContent).toContain('DASHBOARD.INITIAL_SETUP.START');
        expect(start?.disabled).toBe(false);

        dismiss.click();
        redraw(harness);
        expect(updateLayout).toHaveBeenCalledExactlyOnceWith({ ...BASE_LAYOUT, setupHintDismissed: true });
        edit.click();
        redraw(harness);

        expect(edit.getAttribute('aria-pressed')).toBe('false');
        expect(edit.disabled).toBe(true);
        expect(dismiss.disabled).toBe(true);
        expect(start?.disabled).toBe(true);
        expect(dashboard.querySelector('fd-dashboard-setup-card')).toBeInstanceOf(HTMLElement);
        expect(updateLayout).toHaveBeenCalledOnce();

        dismissRequest.next(null);
        dismissRequest.complete();
        await vi.waitFor(() => {
            redraw(harness);
            expect(error).toHaveBeenCalledWith('DASHBOARD.INITIAL_SETUP.SAVE_ERROR');
        });
        expect(edit.disabled).toBe(false);
        expect(dismiss.disabled).toBe(false);

        hideHydration(harness);
        expect(dashboard.querySelector('fd-dashboard-setup-card')).toBeNull();
        button(dashboard, 'DASHBOARD.SETTINGS.SAVE').click();
        redraw(harness);
        expect(dashboard.querySelector('fd-dashboard-setup-card')).toBeNull();
        expect(updateLayout).toHaveBeenCalledTimes(2);
        expect(updateLayout).toHaveBeenLastCalledWith(HIDDEN_HYDRATION);

        layoutRequest.next({ ...account, dashboardLayout: HIDDEN_HYDRATION });
        layoutRequest.complete();
        await vi.waitFor(() => {
            redraw(harness);
            expect(dashboard.querySelector('fd-dashboard-setup-card')).toBeInstanceOf(HTMLElement);
            expect(edit.disabled).toBe(false);
        });
    });
});

describe('Dashboard layout route guard', () => {
    it('keeps a dirty draft when staying and restores persisted visibility after discarding and returning', async () => {
        const { harness, updateLayout, router } = await renderDashboardAsync();
        hideHydration(harness);
        const attempted = router.navigateByUrl(OTHER_URL);
        await chooseDepartureAsync(harness, 'UNSAVED_CHANGES.STAY');
        expect(await attempted).toBe(false);
        expect(router.url).toBe(DASHBOARD_URL);
        expect(element(harness, HYDRATION_TILE).getAttribute('aria-pressed')).toBe('false');

        const discarded = router.navigateByUrl(OTHER_URL);
        await chooseDepartureAsync(harness, 'UNSAVED_CHANGES.DISCARD');
        expect(await discarded).toBe(true);
        expect(updateLayout).not.toHaveBeenCalled();
        expect(router.url).toBe(OTHER_URL);
        await harness.navigateByUrl(DASHBOARD_URL);
        expect(element(harness, HYDRATION_TILE).querySelector('fd-hydration-card')).not.toBeNull();
        expect(button(element(harness, '.dashboard'), EDIT_ACTION).getAttribute('aria-pressed')).toBe('false');
    });

    it('waits for persistence before leaving and allows another attempt if it fails', async () => {
        const { harness, updateLayout, router } = await renderDashboardAsync();
        const first = new Subject<User | null>();
        const retry = new Subject<User | null>();
        updateLayout.mockReturnValueOnce(first).mockReturnValueOnce(retry);
        hideHydration(harness);
        const attempted = router.navigateByUrl(OTHER_URL);
        await chooseDepartureAsync(harness, 'UNSAVED_CHANGES.SAVE');
        expect(first.observed).toBe(true);
        expect(router.url).toBe(DASHBOARD_URL);
        first.error(new Error('Layout unavailable'));
        expect(await attempted).toBe(false);
        redraw(harness);
        expect(element(harness, '.dashboard').textContent).toContain('DASHBOARD.SETTINGS.SAVE_ERROR');

        const saved = router.navigateByUrl(OTHER_URL);
        await chooseDepartureAsync(harness, 'UNSAVED_CHANGES.SAVE');
        expect(retry.observed).toBe(true);
        expect(router.url).toBe(DASHBOARD_URL);
        retry.next(savedUser());
        expect(await saved).toBe(true);
        expect(router.url).toBe(OTHER_URL);
        expect(updateLayout.mock.calls.map(call => call[0])).toEqual([HIDDEN_HYDRATION, HIDDEN_HYDRATION]);
    });
});

describe('Dashboard snapshot recovery', () => {
    it('retries the current date after an empty response and mounts its cards', async () => {
        const { harness, readSnapshot } = await renderDashboardAsync(null);
        const dashboard = element(harness, '.dashboard');
        expect(dashboard.textContent).toContain('DASHBOARD.LOAD_ERROR');
        expect(dashboard.querySelector(HYDRATION_TILE)).toBeNull();
        readSnapshot.mockReturnValueOnce(of(makeSnapshot()));
        button(dashboard, 'ERRORS.RETRY').click();
        redraw(harness);

        expect(dashboard.querySelector(HYDRATION_TILE)).not.toBeNull();
        expect(dashboard.textContent).not.toContain('DASHBOARD.LOAD_ERROR');
        expect(readSnapshot).toHaveBeenCalledTimes(2);
        expect(requiredItem(readSnapshot.mock.calls, 0)[0].date).toEqual(requiredItem(readSnapshot.mock.calls, 1)[0].date);
    });
});

describe('Dashboard hydration toast after an unconfirmed response', () => {
    it('replays an unconfirmed water entry from the toast with the original key and timestamp', async () => {
        useDashboardDay();
        const { harness } = await renderDashboardAsync(makeSnapshot(), null, { realHydration: true });
        const host = TestBed.createComponent(FdUiToastHostComponent);
        const root = host.nativeElement as HTMLElement;
        const http = TestBed.inject(HttpTestingController);
        const request = { method: 'POST', url: environment.apiUrls.hydration };
        const receipt = {
            id: entityId<'hydration-entry'>('00000000-0000-4000-8000-000000000002'),
            timestampUtc: utcInstant(new Date().toISOString()),
            amountMl: 250,
        } satisfies HydrationEntryHttpResponse;
        button(element(harness, HYDRATION_TILE), 'HYDRATION_CARD.ADD_AMOUNT').click();
        const adding = http.expectOne(request);
        const key = adding.request.headers.get('Idempotency-Key');
        expect(key).toBeTruthy();
        adding.flush(null, { status: HttpStatusCode.InternalServerError, statusText: 'No confirmation' });
        redraw(harness);
        host.detectChanges();

        expect(root.textContent).toContain('HYDRATION_CARD.ADD_UNCONFIRMED');
        vi.setSystemTime(new Date(`${DASHBOARD_DATE}T12:01:00`));
        const retry = button(root, 'ERRORS.RETRY');
        retry.click();
        retry.click();
        const replay = http.expectOne(request);
        expect(replay.request.headers.get('Idempotency-Key')).toBe(key);
        expect(replay.request.body).toStrictEqual(adding.request.body);
        replay.flush(receipt);
        redraw(harness);
        expect(
            TestBed.inject(FdUiToastService)
                .toasts()
                .filter(item => !item.leaving),
        ).toMatchObject([{ message: 'HYDRATION_CARD.ADDED_AMOUNT', action: 'HYDRATION_CARD.UNDO', icon: 'water_drop' }]);
        http.verify();
    });
});

describe('Dashboard hydration undo during snapshot retry', () => {
    it('undoes the saved water entry while retrying its dashboard snapshot', async () => {
        useDashboardDay();
        const initial = makeSnapshot();
        const { harness, readSnapshot, refreshSnapshot } = await renderDashboardAsync(initial, null, { realHydration: true });
        const toast = TestBed.createComponent(FdUiToastHostComponent);
        const toastRoot = toast.nativeElement as HTMLElement;
        const http = TestBed.inject(HttpTestingController);
        onTestFinished(() => {
            http.verify();
        });
        const amountMl = 250;
        const entryId = entityId<'hydration-entry'>('00000000-0000-4000-8000-000000000002');
        const timestampUtc = utcInstant(new Date().toISOString());
        const hydrationUrl = environment.apiUrls.hydration;
        const receipt = { id: entryId, timestampUtc, amountMl } satisfies HydrationEntryHttpResponse;
        refreshSnapshot.mockReturnValueOnce(throwError(() => new Error('Dashboard snapshot unavailable')));
        button(element(harness, HYDRATION_TILE), 'HYDRATION_CARD.ADD_AMOUNT').click();
        const adding = http.expectOne({ method: 'POST', url: hydrationUrl });
        expect(adding.request.body).toEqual({ amountMl, timestampUtc });
        adding.flush(receipt);
        redraw(harness);
        toast.detectChanges();

        const retry = new Subject<DashboardSnapshot>();
        readSnapshot.mockReturnValueOnce(retry);
        const retryButton = button(element(harness, '.dashboard'), 'ERRORS.RETRY');
        expect(retryButton.disabled).toBe(false);
        retryButton.click();
        redraw(harness);
        expect(retry.observed).toBe(true);
        expect(readSnapshot.mock.lastCall?.[0].date).toEqual(requiredItem(readSnapshot.mock.calls, 0)[0].date);
        expect(element(harness, '.dashboard__grid > fd-ui-loader .fd-ui-loader').getAttribute('role')).toBe('status');
        const undo = button(toastRoot, 'HYDRATION_CARD.UNDO');
        expect(undo.disabled).toBe(false);
        undo.click();
        toast.detectChanges();
        expect(undo.disabled).toBe(true);

        const deleteRequest = { method: 'DELETE', url: `${hydrationUrl}/${entryId}` };
        const deletion = http.expectOne(deleteRequest);
        undo.click();
        http.expectNone(deleteRequest);

        const restored = new Subject<DashboardSnapshot>();
        refreshSnapshot.mockReturnValueOnce(restored);
        deletion.flush(null, { status: 204, statusText: 'No Content' });
        redraw(harness);
        expect(restored.observed).toBe(true);
        expect(refreshSnapshot).toHaveBeenCalledTimes(2);
        expect(refreshSnapshot.mock.lastCall?.[0].date).toEqual(requiredItem(readSnapshot.mock.calls, 0)[0].date);
        restored.next(initial);
        restored.complete();
        redraw(harness);
        expect(harness.routeNativeElement?.querySelector('.dashboard__grid > fd-ui-loader .fd-ui-loader')).toBeNull();

        expect(retry.observed).toBe(true);
        const staleTotal = 750;
        retry.next({ ...initial, hydration: { dateUtc: calendarDate(DASHBOARD_DATE), totalMl: staleTotal, goalMl: 2000 } });
        retry.complete();
        redraw(harness);
        toast.detectChanges();
        expect(element(harness, `${HYDRATION_TILE} [role="progressbar"]`).getAttribute('aria-valuenow')).toBe('500');
        http.expectNone(deleteRequest);
        expect(toastRoot.querySelector('.fd-ui-toast-host__item:not(.is-leaving) .fd-ui-toast-host__action')).toBeNull();
    });
});

describe('Dashboard nutrition trend', () => {
    const yesterday = '2026-05-17';
    const trendSelector = 'fd-nutrition-weekly-trend-card';

    it('passes personal goals and distinguishes a recorded zero from a day without records', async () => {
        useDashboardDay();
        const snapshot = makeSnapshot();
        snapshot.dashboardLayout = null;
        const totals = { totalCalories: 0, averageProteins: 0, averageFats: 0, averageCarbs: 0, averageFiber: 0 };
        snapshot.statistics = { ...totals, proteinGoal: 100, fatGoal: 60, carbGoal: 200, fiberGoal: 30 };
        const date = new Date(`${DASHBOARD_DATE}T08:15:00`).toISOString();
        const meal = nutritionMealFixture({ date, totalCalories: 0, totalProteins: 0 });
        snapshot.meals = { items: [meal], total: 1 };
        snapshot.weeklyCalories = [
            { date: yesterday, calories: 0 },
            { date: `${DASHBOARD_DATE}T00:00:00`, calories: 0 },
        ];
        const { harness } = await renderDashboardAsync(snapshot);
        const card = getDebugNode(element(harness, trendSelector))?.injector.get(NutritionWeeklyTrendCardComponent);
        expect(card?.nutrientGoals()).toEqual({ proteins: 100, fats: 60, carbs: 200, fiber: 30 });
        expect(card?.points()).toEqual([
            { date: yesterday, calories: 0 },
            { date: `${DASHBOARD_DATE}T00:00:00`, calories: 0, hasEntries: true },
        ]);
    });

    it('keeps the chosen nutrient, range and other query parameters when opening a day and returning to today', async () => {
        useDashboardDay();
        const snapshot = makeSnapshot();
        snapshot.dashboardLayout = null;
        snapshot.weeklyCalories = [
            { date: yesterday, calories: 1200 },
            { date: DASHBOARD_DATE, calories: 0 },
        ];
        const { harness, readSnapshot, router } = await renderDashboardAsync(snapshot, null, {
            startUrl: `${DASHBOARD_URL}&campaign=diary`,
        });
        const trend = element(harness, trendSelector);
        const today = element(harness, '.dashboard__today-action');
        expect(today.hidden).toBe(true);
        button(trend, 'NUTRITION_TREND.THREE_DAYS').click();
        const proteinSelector = `${trendSelector} .nutrition-trend__metric--proteins`;
        element(harness, proteinSelector).click();
        redraw(harness);
        element(harness, `${trendSelector} button[aria-label*="17 May"]`).click();
        redraw(harness);
        const link = element(harness, `${trendSelector} a[href*="date=${yesterday}"]`);
        expect(link.getAttribute('href')).toContain('campaign=diary');
        expect(router.parseUrl(router.url).queryParams['date']).toBe(DASHBOARD_DATE);

        const pending = new Subject<DashboardSnapshot>();
        readSnapshot.mockReturnValueOnce(pending);
        link.click();
        await vi.waitFor(() => {
            redraw(harness);
            expect(pending.observed).toBe(true);
        });
        expect(readSnapshot.mock.lastCall?.[0].date.toISOString()).toBe(`${yesterday}T00:00:00.000Z`);
        expect(harness.routeNativeElement?.querySelector(trendSelector)).toBeNull();
        expect(element(harness, 'fd-page-skeleton [data-skeleton="nutrition"]')).toBeTruthy();
        pending.next({ ...snapshot, date: yesterday, dateTo: yesterday, weeklyCalories: [{ date: yesterday, calories: 0 }] });
        pending.complete();
        redraw(harness);
        expect(today.hidden).toBe(false);
        button(today, 'DASHBOARD.TITLE_SHORT').click();
        await vi.waitFor(() => {
            redraw(harness);
            expect(router.url).toBe('/dashboard?campaign=diary');
        });
        expect(readSnapshot.mock.lastCall?.[0].date.toISOString()).toBe(`${DASHBOARD_DATE}T00:00:00.000Z`);
        expect(today.hidden).toBe(true);
        expect(element(harness, proteinSelector).getAttribute('aria-pressed')).toBe('true');
        expect(button(element(harness, trendSelector), 'NUTRITION_TREND.THREE_DAYS').getAttribute('aria-checked')).toBe('true');
    });
});

describe('Dashboard date filter and route state', () => {
    it('publishes loading and applied period independently and rejects an invalid calendar date', async () => {
        const pending = new Subject<DashboardSnapshot>();
        const { harness, developmentScreens, readSnapshot, router } = await renderDashboardAsync(makeSnapshot(), null, {
            initialRead: pending,
        });
        const screen = dashboardScreen(developmentScreens);
        expect(screen.read()).toMatchObject({ date: DASHBOARD_DATE, loading: true, error: null, appliedPeriod: null });
        const skeleton = element(harness, 'fd-page-skeleton');
        expect(skeleton.querySelector('[data-skeleton="summary"]')).not.toBeNull();
        expect(skeleton.querySelector('[data-skeleton="hydration"]')).not.toBeNull();
        expect(skeleton.querySelector('fd-hydration-card, fd-day-nutrition-summary, fd-meal-timeline, button, input')).toBeNull();

        await expect(screen.setFiltersAsync({ date: '2026-02-30' })).rejects.toThrow('Expected a valid calendar date');
        expect(router.url).toBe(DASHBOARD_URL);
        expect(readSnapshot).toHaveBeenCalledTimes(1);
        pending.next(makeSnapshot());
        pending.complete();
        redraw(harness);

        expect(screen.read()).toMatchObject({
            date: DASHBOARD_DATE,
            loading: false,
            error: null,
            appliedPeriod: { dateFrom: DASHBOARD_DATE, dateTo: DASHBOARD_DATE },
            calories: 1200,
        });
        expect(element(harness, HYDRATION_TILE).querySelector('fd-hydration-card')).not.toBeNull();
        expect(screen.isDirty?.()).toBe(false);
        hideHydration(harness);
        expect(screen.isDirty?.()).toBe(true);
    });

    it('accepts the already explicit date without restarting or changing the current route', async () => {
        const url = `${DASHBOARD_URL}&campaign=diary`;
        const { developmentScreens, readSnapshot, router } = await renderDashboardAsync(makeSnapshot(), null, { startUrl: url });
        const screen = dashboardScreen(developmentScreens);

        await expect(screen.setFiltersAsync({ date: DASHBOARD_DATE })).resolves.toBeUndefined();
        expect(router.url).toBe(url);
        expect(readSnapshot).toHaveBeenCalledTimes(1);
    });

    it('normalizes duplicate date values to a single explicit selection', async () => {
        const { developmentScreens, readSnapshot, router } = await renderDashboardAsync(makeSnapshot(), null, {
            startUrl: `${DASHBOARD_URL}&date=2026-05-12&campaign=diary`,
        });
        const screen = dashboardScreen(developmentScreens);

        await screen.setFiltersAsync({ date: DASHBOARD_DATE });

        expect(router.parseUrl(router.url).queryParams).toEqual({ date: DASHBOARD_DATE, campaign: 'diary' });
        expect(readSnapshot).toHaveBeenCalledTimes(1);
    });

    it('pins the current day when the route follows today and no date is explicit', async () => {
        useDashboardDay();
        const { developmentScreens, readSnapshot, router } = await renderDashboardAsync(makeSnapshot(), null, {
            startUrl: '/dashboard?campaign=diary',
        });
        const screen = dashboardScreen(developmentScreens);

        await screen.setFiltersAsync({ date: DASHBOARD_DATE });

        expect(router.parseUrl(router.url).queryParams).toEqual({ campaign: 'diary', date: DASHBOARD_DATE });
        expect(readSnapshot).toHaveBeenCalledTimes(1);
    });
});

it('stores the quick-add draft before navigating to weight history', async () => {
    useDashboardDay();
    const { harness, router } = await renderDashboardAsync(makeSnapshot());
    const user = entityId<'user'>('dashboard-owner');
    vi.spyOn(TestBed.inject(AuthService), 'getUserId').mockReturnValue(user);
    const drafts = TestBed.inject(AiMealInputDraftService);
    const composer = element(harness, 'fd-dashboard-quick-add');
    typeComposerText(composer, 'Soup with beans');
    redraw(harness);
    const origin = new DashboardMeasurementOrigin('weight');
    const path = document.location.pathname;
    await router.navigateByUrl('/weight-history', { info: origin });
    expect(router.url).toBe('/weight-history');
    expect(drafts.take(user, path)).toBe('Soup with beans');
});

describe('Dashboard quick add before the first snapshot', () => {
    const quickAdd = 'fd-dashboard-quick-add';

    it.each([false, true])('keeps the same focused input and draft when the first response arrives (premium=%s)', async premium => {
        useDashboardDay();
        const pending = new Subject<DashboardSnapshot>();
        const { harness } = await renderDashboardAsync(makeSnapshot(), null, { initialRead: pending, realMealComposer: premium });
        const composer = element(harness, quickAdd);
        const input = composerInput(composer);
        expect(element(harness, 'fd-page-skeleton').contains(composer)).toBe(false);
        expect(input.closest('[inert], [hidden], [aria-hidden="true"]')).toBeNull();
        expect(input.disabled).toBe(false);
        input.focus();
        typeComposerText(composer, 'Eggs and toast');
        redraw(harness);
        expect(document.activeElement).toBe(input);

        pending.next(makeSnapshot());
        pending.complete();
        redraw(harness);

        expect(harness.routeNativeElement?.querySelector('fd-page-skeleton')).toBeNull();
        expect(element(harness, quickAdd)).toBe(composer);
        expect(composerInput(composer)).toBe(input);
        expect(input.value).toBe('Eggs and toast');
        expect(document.activeElement).toBe(input);
    });

    it('keeps the draft editable after a load failure and throughout retry', async () => {
        useDashboardDay();
        const pending = new Subject<DashboardSnapshot>();
        const retry = new Subject<DashboardSnapshot>();
        const { harness, readSnapshot } = await renderDashboardAsync(makeSnapshot(), null, { initialRead: pending });
        const composer = element(harness, quickAdd);
        const input = composerInput(composer);
        typeComposerText(composer, 'Soup');
        pending.error(new Error('Dashboard temporarily unavailable'));
        redraw(harness);

        const alert = element(harness, `${quickAdd} + [role="alert"]`);
        expect(alert.textContent).toContain('DASHBOARD.LOAD_ERROR');
        expect(composerInput(element(harness, quickAdd))).toBe(input);
        expect(input.value).toBe('Soup');
        expect(input.disabled).toBe(false);
        readSnapshot.mockReturnValueOnce(retry);
        button(alert, 'ERRORS.RETRY').click();
        redraw(harness);
        expect(retry.observed).toBe(true);
        expect(composerInput(element(harness, quickAdd))).toBe(input);
        input.focus();
        typeComposerText(composer, 'Soup and bread');
        retry.next(makeSnapshot());
        retry.complete();
        redraw(harness);
        expect(alert.hidden).toBe(true);
        expect(composerInput(element(harness, quickAdd))).toBe(input);
        expect(input.value).toBe('Soup and bread');
        expect(document.activeElement).toBe(input);
    });

    it('never offers quick add while opening a past date', async () => {
        useDashboardDay();
        const date = '2026-05-17';
        const pending = new Subject<DashboardSnapshot>();
        const { harness } = await renderDashboardAsync(makeSnapshot(), null, { startUrl: `/dashboard?date=${date}`, initialRead: pending });
        const dashboard = element(harness, '.dashboard');
        expect(dashboard.querySelector('fd-page-skeleton')).not.toBeNull();
        expect(dashboard.querySelector(quickAdd)).toBeNull();
        pending.next({ ...makeSnapshot(), date, dateTo: date });
        pending.complete();
        redraw(harness);
        expect(dashboard.querySelector('fd-page-skeleton')).toBeNull();
        expect(dashboard.querySelector(quickAdd)).toBeNull();
    });
});

describe('Personal meal reminder destination', () => {
    it('asks to leave a draft only once when the reminder redirects to another day', async () => {
        useDashboardDay();
        const { router, harness } = await renderDashboardAsync();
        const checkAccess = vi.fn(() => true);
        router.resetConfig([
            { path: 'dashboard', canActivate: [checkAccess], children: dashboardRoutes },
            {
                path: 'meals/add',
                component: OtherPageComponent,
                canDeactivate: [editorUnsavedChangesGuard],
                runGuardsAndResolvers: 'paramsOrQueryParamsChange',
            },
        ]);
        const editor = await harness.navigateByUrl('/meals/add?taskId=dinner', OtherPageComponent);
        await harness.navigateByUrl('/dashboard?intent=log-meal&date=2026-05-17');
        expect(router.url).toBe('/meals/add?dateFrom=2026-05-17&dateTo=2026-05-17');
        expect(checkAccess).toHaveBeenCalledOnce();
        expect(editor.canLeaveAsync).toHaveBeenCalledOnce();
        editor.canLeaveAsync.mockResolvedValue(false);
        expect(await router.navigateByUrl('/meals/add?taskId=lunch')).toBe(false);
        expect(editor.canLeaveAsync).toHaveBeenCalledTimes(2);
    });

    it('uses the profile calendar day when a notification arrives across midnight', async () => {
        useDashboardDay();
        vi.setSystemTime(new Date('2026-05-18T12:15:00Z'));
        const account = { ...savedUser(), timeZoneId: 'Pacific/Kiritimati' };
        const { router, readSnapshot } = await renderDashboardAsync(makeSnapshot(), account, {
            startUrl: '/dashboard?intent=log-meal&date=2026-05-18',
        });
        expect(router.url).toBe('/meals/add?dateFrom=2026-05-18&dateTo=2026-05-18');
        expect(readSnapshot).not.toHaveBeenCalled();
    });

    it('opens an older reminder in the editor with the original date and push receipt, even from the dashboard', async () => {
        useDashboardDay();
        const { router, harness } = await renderDashboardAsync();
        const day = '2026-05-17';
        const receipt = 'notificationId=11111111-1111-1111-1111-111111111111&notificationUserId=user-a';
        await harness.navigateByUrl(`/dashboard?intent=log-meal&date=${day}&${receipt}`);
        expect(router.url).toBe(`/meals/add?dateFrom=${day}&dateTo=${day}&${receipt}`);
    });

    it.each([true, false])('focuses the available meal entry action once (premium=%s)', async premium => {
        useDashboardDay();
        const { router, harness, readSnapshot } = await renderDashboardAsync(makeSnapshot(), null, {
            startUrl: `/dashboard?intent=log-meal&campaign=diary&date=${DASHBOARD_DATE}`,
            realMealComposer: premium,
        });
        await harness.fixture.whenStable();
        const selector = premium ? '.ai-input-bar__input' : '.ai-input-action-bar__manual button';
        expect(document.activeElement).toBe(element(harness, `fd-dashboard-quick-add ${selector}`));
        expect(router.url).toBe(`/dashboard?campaign=diary&date=${DASHBOARD_DATE}`);
        expect(readSnapshot).toHaveBeenCalledTimes(1);
    });
});

describe('Dashboard date selection recovery and localization', () => {
    it('rejects a pending registered date change when a different route supersedes it', async () => {
        const { harness, developmentScreens, readSnapshot, router } = await renderDashboardAsync();
        const screen = dashboardScreen(developmentScreens);
        const change = screen.setFiltersAsync({ date: '2026-05-12' });
        const leave = harness.navigateByUrl(OTHER_URL);
        await expect(change).rejects.toThrow('Dashboard date navigation was cancelled.');
        await leave;

        expect(router.url).toBe(OTHER_URL);
        expect(developmentScreens.has('dashboard')).toBe(false);
        expect(readSnapshot).toHaveBeenCalledOnce();
    });

    it('retries the newly requested historical date and preserves the unrelated route query', async () => {
        const day = '2026-05-12';
        const { harness, developmentScreens, readSnapshot, router } = await renderDashboardAsync(makeSnapshot(), null, {
            startUrl: `${DASHBOARD_URL}&campaign=diary`,
        });
        const screen = dashboardScreen(developmentScreens);
        readSnapshot.mockReturnValueOnce(throwError(() => new Error('Dashboard request unavailable')));
        await screen.setFiltersAsync({ date: day });
        redraw(harness);

        expect(router.parseUrl(router.url).queryParams).toEqual({ campaign: 'diary', date: day });
        expect(readSnapshot.mock.lastCall?.[0].date.toISOString()).toBe(`${day}T00:00:00.000Z`);
        expect(screen.read()).toMatchObject({ date: day, loading: false, error: 'DASHBOARD.LOAD_ERROR', appliedPeriod: null });
        const alert = element(harness, '.dashboard__body > [role="alert"]');
        expect(alert.hidden).toBe(false);
        expect(alert.textContent).toContain('DASHBOARD.LOAD_ERROR');

        readSnapshot.mockReturnValueOnce(of({ ...makeSnapshot(), date: day, dateTo: day }));
        button(alert, 'ERRORS.RETRY').click();
        redraw(harness);

        expect(readSnapshot.mock.calls.map(([query]) => query.date.toISOString())).toEqual([
            `${DASHBOARD_DATE}T00:00:00.000Z`,
            `${day}T00:00:00.000Z`,
            `${day}T00:00:00.000Z`,
        ]);
        expect(alert.hidden).toBe(true);
        expect(screen.read()).toMatchObject({ date: day, error: null, appliedPeriod: { dateFrom: day, dateTo: day } });
    });

    it('updates the date button label and silently reloads the selected date when the language changes', async () => {
        const { harness, readSnapshot, refreshSnapshot, router } = await renderDashboardAsync();
        const translate = TestBed.inject(TranslateService);
        const dateButtonSelector = '.dashboard__date-button button';
        expect(element(harness, dateButtonSelector).getAttribute('aria-label')).toBe('18 May 2026');

        translate.use('ru');
        redraw(harness);

        expect(element(harness, dateButtonSelector).getAttribute('aria-label')).toBe('18 мая 2026');
        expect(router.url).toBe(DASHBOARD_URL);
        expect(readSnapshot).toHaveBeenCalledTimes(1);
        expect(refreshSnapshot).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ date: new Date(`${DASHBOARD_DATE}T00:00:00.000Z`), locale: 'ru' }),
            expect.anything(),
        );
    });
});

describe('Dashboard recognition quick add', () => {
    it('keeps the snapshot while writing and refreshes after a meal is actually created', async () => {
        useDashboardDay();
        const { harness, developmentScreens, createAiMeal, readSnapshot, refreshSnapshot } = await renderDashboardAsync();
        const screen = dashboardScreen(developmentScreens);
        const pending = new Subject<Meal | null>();
        const quickAdd = harness.fixture.debugElement.query(By.directive(DashboardQuickAddComponent))
            .componentInstance as DashboardQuickAddComponent;
        const result: AiInputBarResult = {
            source: 'Text',
            recognizedAtUtc: `${DASHBOARD_DATE}T12:00:00.000Z`,
            items: [{ nameEn: 'Soup', amount: 250, unit: 'g', calories: 300, proteins: 14, fats: 8, carbs: 35, fiber: 5, alcohol: 0 }],
        };
        const created: Meal = {
            id: entityId<'meal'>('soup'),
            date: utcInstant(result.recognizedAtUtc),
            mealType: 'Lunch',
            totalCalories: 300,
            totalProteins: 14,
            totalFats: 8,
            totalCarbs: 35,
            totalFiber: 5,
            totalAlcohol: 0,
            isNutritionAutoCalculated: true,
            items: [],
            aiSessions: [],
        };
        quickAdd.mealCreateRequested.emit(result);
        expect(createAiMeal).toHaveBeenCalledExactlyOnceWith(result);
        expect(refreshSnapshot).not.toHaveBeenCalled();

        createAiMeal.mockReturnValueOnce(pending);
        quickAdd.mealCreateRequested.emit(result);
        expect(pending.observed).toBe(true);
        expect(screen.read()).toMatchObject({ calories: 1200, loading: false });
        expect(refreshSnapshot).not.toHaveBeenCalled();

        const snapshot = makeSnapshot();
        refreshSnapshot.mockReturnValueOnce(of({ ...snapshot, statistics: { ...snapshot.statistics, totalCalories: 1500 } }));
        pending.next(created);
        pending.complete();
        redraw(harness);

        expect(readSnapshot).toHaveBeenCalledTimes(1);
        expect(refreshSnapshot).toHaveBeenCalledTimes(1);
        expect(screen.read()).toMatchObject({ calories: 1500, loading: false });
    });
});

const DASHBOARD_AI_MEAL_NAME = 'Lentil soup';
const DASHBOARD_AI_MEAL_AMOUNT = 200;
const DASHBOARD_AI_MEAL_NUTRIENTS = { calories: 160, protein: 8, fat: 4, carbs: 24, fiber: 6, alcohol: 0 };

describe('Dashboard independent meal recognition drafts', () => {
    it.each(['close button', 'Escape'])('replaces the Dinner row and restores focus and its draft after %s', async close => {
        useDashboardDay();
        const { harness } = await renderDashboardAsync(makeSnapshot(), savedUser(), { realMealComposer: true });
        const dinner = dashboardMealSlot(harness, 'DINNER');
        const trigger = button(dinner, 'MEALS_PREVIEW.ADD_TO_MEAL');
        trigger.focus();
        trigger.click();
        redraw(harness);

        const panel = element(harness, '.meals-preview__ai-panel:not([hidden])');
        const input = composerInput(panel);
        expect(trigger.hidden).toBe(true);
        expect(trigger.getAttribute('aria-controls')).toBe(panel.id);
        expect(document.activeElement).toBe(input);
        typeComposerText(panel, DASHBOARD_AI_MEAL_NAME);
        if (close === 'Escape') {
            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        } else {
            button(panel, 'MEALS_PREVIEW.COLLAPSE_MEAL').click();
        }
        redraw(harness);

        expect(panel.hidden).toBe(true);
        expect(trigger.hidden).toBe(false);
        expect(trigger.getAttribute('aria-expanded')).toBe('false');
        expect(document.activeElement).toBe(trigger);
        trigger.click();
        redraw(harness);
        expect(panel.hidden).toBe(false);
        expect(document.activeElement).toBe(composerInput(panel));
        expect(composerInput(panel).value).toBe(DASHBOARD_AI_MEAL_NAME);
    });

    it.each(['dinner', 'quick add'] as const)('clears only the submitting composer after %s saves a meal', async source => {
        useDashboardDay();
        const { harness } = await renderDashboardAsync(
            makeSnapshot(),
            { ...savedUser(), dashboardLayout: BASE_LAYOUT, aiConsentAcceptedAt: utcInstant(`${DASHBOARD_DATE}T11:00:00Z`) },
            { realMealComposer: true },
        );
        const http = TestBed.inject(HttpTestingController);
        onTestFinished(() => {
            http.verify();
        });
        const quickAdd = element(harness, 'fd-dashboard-quick-add');
        const dinner = dashboardMealSlot(harness, 'DINNER');
        button(dinner, 'MEALS_PREVIEW.ADD_TO_MEAL').click();
        redraw(harness);

        const [submitting, other] = source === 'dinner' ? [dinner, quickAdd] : [quickAdd, dinner];
        const otherDraft = 'A separate unsent meal description';
        typeComposerText(other, otherDraft);

        const review = await reviewDashboardAiMealAsync(harness, http, submitting);
        button(review, 'AI_REVIEW.SAVE').click();
        const write = http.expectOne(
            request => request.method === 'POST' && /\/meals\/recognitions\/[\da-f-]+\/confirm$/iu.test(request.url),
        );
        expect(write.request.body).toMatchObject({ aiSessions: [{ source: 'Text' }] });
        expect(composerInput(other).value).toBe(otherDraft);
        redraw(harness);
        const panel = element(harness, '.meals-preview__ai-panel:not([hidden])');
        expect(button(panel, 'MEALS_PREVIEW.COLLAPSE_MEAL').disabled).toBe(true);
        panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        redraw(harness);
        expect(panel.hidden).toBe(false);
        write.flush(dashboardAiMealResponse());
        redraw(harness);

        expect(panel.hidden).toBe(source === 'dinner');
        expect(composerInput(other).value).toBe(otherDraft);
        expect(composerInput(submitting).value).toBe('');
        expect(submitting.querySelector('fd-ai-photo-result')).toBeNull();
        http.expectNone(request => request.method === 'POST' && /\/meals\/recognitions\/[\da-f-]+\/confirm$/iu.test(request.url));
    });
});

it('keeps Breakfast open when an earlier Dinner save clears its own draft', async () => {
    useDashboardDay();
    const { harness } = await renderDashboardAsync(
        makeSnapshot(),
        { ...savedUser(), dashboardLayout: BASE_LAYOUT, aiConsentAcceptedAt: utcInstant(`${DASHBOARD_DATE}T11:00:00Z`) },
        { realMealComposer: true },
    );
    const http = TestBed.inject(HttpTestingController);
    onTestFinished(() => {
        http.verify();
    });
    const breakfast = dashboardMealSlot(harness, 'BREAKFAST');
    const dinner = dashboardMealSlot(harness, 'DINNER');
    const breakfastButton = button(breakfast, 'MEALS_PREVIEW.ADD_TO_MEAL');
    const dinnerButton = button(dinner, 'MEALS_PREVIEW.ADD_TO_MEAL');
    const breakfastDraft = 'An unsent breakfast description';
    breakfastButton.click();
    redraw(harness);
    typeComposerText(breakfast, breakfastDraft);
    const breakfastInput = composerInput(breakfast);
    dinnerButton.click();
    redraw(harness);
    expect(breakfastButton.getAttribute('aria-expanded')).toBe('false');
    const review = await reviewDashboardAiMealAsync(harness, http, dinner);

    button(review, 'AI_REVIEW.SAVE').click();
    const write = http.expectOne(request => request.method === 'POST' && /\/meals\/recognitions\/[\da-f-]+\/confirm$/iu.test(request.url));
    expect(write.request.body).toMatchObject({ mealType: 'DINNER', aiSessions: [{ source: 'Text' }] });
    expect(breakfastButton.disabled).toBe(false);
    breakfastButton.click();
    redraw(harness);
    expect(breakfastButton.getAttribute('aria-expanded')).toBe('true');
    expect(breakfastButton.disabled).toBe(true);
    expect(dinnerButton.getAttribute('aria-expanded')).toBe('false');

    write.flush(dashboardAiMealResponse());
    redraw(harness);

    expect(breakfastButton.getAttribute('aria-expanded')).toBe('true');
    expect(breakfastButton.disabled).toBe(false);
    expect(composerInput(breakfast)).toBe(breakfastInput);
    expect(breakfastInput.value).toBe(breakfastDraft);
    expect(composerInput(dinner).value).toBe('');
    expect(dinner.querySelector('fd-ai-photo-result')).toBeNull();
    http.expectNone(request => request.method === 'POST' && /\/meals\/recognitions\/[\da-f-]+\/confirm$/iu.test(request.url));
});

function dashboardMealSlot(harness: RouterTestingHarness, slot: 'BREAKFAST' | 'DINNER'): Element {
    const entries = element(harness, 'fd-meal-timeline').querySelectorAll('fd-meals-preview-entry');
    const entry = Array.from(entries).find(item => item.textContent.includes(`MEAL_CARD.MEAL_TYPES.${slot}`));
    if (entry === undefined) {
        throw new Error(`Expected the empty ${slot} slot`);
    }
    return entry;
}

async function reviewDashboardAiMealAsync(harness: RouterTestingHarness, http: HttpTestingController, composer: Element): Promise<Element> {
    const name = DASHBOARD_AI_MEAL_NAME;
    const amount = DASHBOARD_AI_MEAL_AMOUNT;
    const nutrients = DASHBOARD_AI_MEAL_NUTRIENTS;
    typeComposerText(composer, name);
    redraw(harness);
    button(composer, 'AI_INPUT_BAR.ADD_ACTION').click();
    const parsing = await vi.waitFor(() => http.expectOne(request => request.url.endsWith('/ai/food/text')));
    expect(parsing.request.body).toEqual({ text: name });
    parsing.flush({ items: [{ nameEn: name, amount, unit: 'g', confidence: 1 }] });
    http.expectOne(request => request.url.endsWith('/ai/food/nutrition')).flush({
        ...nutrients,
        items: [{ name, amount, unit: 'g', ...nutrients }],
    });
    redraw(harness);
    const review = composer.querySelector('fd-ai-photo-result');
    if (review === null) {
        throw new Error('Expected the submitting composer to show its meal review');
    }
    expect(review.textContent).toContain(name);
    return review;
}

function dashboardAiMealResponse(): MealHttpResponse {
    const nutrients = DASHBOARD_AI_MEAL_NUTRIENTS;
    return {
        id: '32de1050-da71-4ebb-9e46-7344b563b407',
        date: `${DASHBOARD_DATE}T12:00:00Z`,
        totalCalories: nutrients.calories,
        totalProteins: nutrients.protein,
        totalFats: nutrients.fat,
        totalCarbs: nutrients.carbs,
        totalFiber: nutrients.fiber,
        totalAlcohol: nutrients.alcohol,
        isNutritionAutoCalculated: true,
        items: [],
    };
}

function composerInput(composer: ParentNode): HTMLInputElement {
    const input = composer.querySelector('input.ai-input-bar__input');
    if (!(input instanceof HTMLInputElement)) {
        throw new Error('Expected the rendered meal description input');
    }
    return input;
}

function typeComposerText(composer: ParentNode, text: string): void {
    const input = composerInput(composer);
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function findLazyDialogAsync(
    harness: RouterTestingHarness,
    dialog: { selector: string; loadAsync: () => Promise<unknown> },
): Promise<HTMLElement> {
    await dialog.loadAsync();
    return vi.waitFor(() => {
        redraw(harness);
        const mounted = document.querySelectorAll<HTMLElement>(dialog.selector);
        expect(mounted).toHaveLength(1);
        return requiredItem(mounted, 0);
    });
}

function nutritionSnapshot(day = DASHBOARD_DATE): DashboardSnapshot {
    const breakfast = nutritionMealFixture({
        id: 'breakfast',
        date: new Date(`${day}T08:15:00`).toISOString(),
        mealType: 'BREAKFAST',
        totalCalories: 470,
        totalProteins: 30,
        totalFats: 15,
        totalCarbs: 45,
        totalFiber: 4,
    });
    const dinner = nutritionMealFixture({
        id: 'dinner',
        date: new Date(`${day}T19:45:00`).toISOString(),
        mealType: 'DINNER',
        totalCalories: 730,
        totalProteins: 50,
        totalFats: 25,
        totalCarbs: 55,
        totalFiber: 6,
    });
    return { ...makeSnapshot(), date: day, dateTo: day, meals: { total: 2, items: [dinner, breakfast] } };
}

describe('Dashboard inline nutrition details', () => {
    it('stops replay at the selected meal, then returns to the paused timeline on Escape', async () => {
        const { harness, dialogs, readSnapshot, refreshSnapshot } = await renderDashboardAsync(nutritionSnapshot());
        const open = vi.spyOn(dialogs, 'open');
        const summary = element(harness, SUMMARY);
        button(summary, 'DASHBOARD.DAY_SUMMARY.REPLAY').click();
        redraw(harness);
        expect(element(harness, CURRENT_MEAL).textContent).toContain('08:15');
        expect(button(summary, 'DASHBOARD.DAY_SUMMARY.PAUSE').disabled).toBe(false);

        element(harness, CALORIES).click();
        redraw(harness);
        const details = element(harness, INLINE_DETAILS);
        expect(summary.contains(details)).toBe(true);
        expect(details.querySelectorAll('.source')).toHaveLength(1);
        expect(details.textContent).toContain('470');
        expect(details.textContent).not.toContain('730');
        details.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        redraw(harness);
        expect(summary.querySelector(INLINE_DETAILS)).toBeNull();
        expect(element(harness, CURRENT_MEAL).textContent).toContain('08:15');
        expect(button(summary, 'DASHBOARD.DAY_SUMMARY.PLAY').disabled).toBe(false);
        harness.fixture.destroy();
        expect(open).not.toHaveBeenCalled();
        expect(readSnapshot).toHaveBeenCalledOnce();
        expect(refreshSnapshot).not.toHaveBeenCalled();
        expect(document.querySelector(INLINE_DETAILS)).toBeNull();
    });

    it('retries the selected historical day and opens its full breakdown from the keyboard without another request', async () => {
        useDashboardDay();
        const historicalDate = '2026-05-17';
        const startUrl = `/dashboard?date=${historicalDate}`;
        const { harness, router, readSnapshot, refreshSnapshot, dialogs } = await renderDashboardAsync(null, null, { startUrl });
        const open = vi.spyOn(dialogs, 'open');
        const dashboard = element(harness, '.dashboard');
        readSnapshot.mockReturnValueOnce(of(nutritionSnapshot(historicalDate)));
        button(dashboard, 'ERRORS.RETRY').click();
        redraw(harness);
        expect(element(harness, CURRENT_MEAL).textContent).toContain('19:45');
        const calories = element(harness, CALORIES);
        expect(calories.getAttribute('role')).toBe('button');
        calories.focus();
        calories.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        redraw(harness);
        expect(calories.getAttribute('aria-pressed')).toBe('true');
        const details = element(harness, INLINE_DETAILS);
        expect(details.querySelectorAll('.source')).toHaveLength(2);
        expect(details.textContent).toContain('08:15');
        expect(details.textContent).toContain('19:45');
        button(element(harness, SUMMARY), 'DASHBOARD.DAY_SUMMARY.CLOSE').click();
        redraw(harness);
        expect(dashboard.querySelector(INLINE_DETAILS)).toBeNull();
        expect(calories.getAttribute('aria-pressed')).toBe('false');
        expect(document.activeElement).toBe(calories);
        expect(element(harness, CURRENT_MEAL).textContent).toContain('19:45');
        expect(router.url).toBe(startUrl);
        expect(element(harness, '.dashboard')).toBe(dashboard);
        expect(readSnapshot.mock.calls.map(([query]) => query.date.toISOString().slice(0, DASHBOARD_DATE.length))).toEqual([
            historicalDate,
            historicalDate,
        ]);
        expect(refreshSnapshot).not.toHaveBeenCalled();
        expect(open).not.toHaveBeenCalled();
    });
});

describe('Dashboard inline hydration history', () => {
    it('opens history inside the water card and removes it when leaving Dashboard', async () => {
        const { harness } = await renderDashboardAsync();

        element(harness, `${HYDRATION_TILE} .hydration-card__history button`).click();
        redraw(harness);
        const history = element(harness, HYDRATION_HISTORY);
        expect(history.textContent).toContain('HYDRATION_CARD.HISTORY_EMPTY');
        expect(history.querySelector('.hydration-history__total')?.textContent).toContain('500');

        await harness.navigateByUrl(OTHER_URL, OtherPageComponent);
        redraw(harness);
        expect(harness.routeNativeElement?.textContent).toContain('Another page');
        expect(history.isConnected).toBe(false);
    });

    it('opens goal settings from the rendered hydration history', async () => {
        const timestampUtc = utcInstant('2026-05-18T08:15:00Z');
        const snapshot: DashboardSnapshot = {
            ...makeSnapshot(),
            hydrationHistory: {
                entries: [{ id: entityId<'hydration-entry'>('00000000-0000-4000-8000-000000000001'), timestampUtc, amountMl: 175 }],
                hasMore: false,
            },
        };
        const { harness, router } = await renderDashboardAsync(snapshot);

        button(element(harness, HYDRATION_TILE), 'HYDRATION_CARD.OPEN_DETAILS').click();
        redraw(harness);
        const history = element(harness, HYDRATION_HISTORY);
        expect(history.querySelector('.hydration-history__total')?.textContent).toContain('500');
        expect(history.querySelector('time')?.getAttribute('datetime')).toBe(timestampUtc);
        expect(history.querySelector('.hydration-history__amount')?.textContent).toContain('175');

        button(history, 'HYDRATION_CARD.EDIT_GOAL').click();
        await harness.fixture.whenStable();
        expect(router.url).toBe('/goals');
        expect(history.isConnected).toBe(false);
    });
});

describe('Dashboard hydration history deletion', () => {
    it.each(['close button', 'Escape'])('ends inline undo on %s without a second write', async close => {
        useDashboardDay();
        const timestampUtc = utcInstant(new Date().toISOString());
        const entry = { id: entityId<'hydration-entry'>('00000000-0000-4000-8000-000000000001'), timestampUtc, amountMl: 500 };
        const snapshot = { ...makeSnapshot(), hydrationHistory: { entries: [entry], hasMore: false } };
        const { harness, refreshSnapshot } = await renderDashboardAsync(snapshot, null, { realHydration: true });
        const http = TestBed.inject(HttpTestingController);
        const opener = button(element(harness, HYDRATION_TILE), 'HYDRATION_CARD.OPEN_DETAILS');
        opener.click();
        redraw(harness);
        const history = element(harness, HYDRATION_HISTORY);
        button(history, 'HYDRATION_CARD.HISTORY_REMOVE').click();
        redraw(harness);

        const deletion = http.expectOne({ method: 'DELETE', url: `${environment.apiUrls.hydration}/${entry.id}` });
        deletion.flush(null, { status: 204, statusText: 'No Content' });
        redraw(harness);
        if (close === 'Escape') {
            button(history, 'HYDRATION_CARD.HISTORY_RESTORE').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        } else {
            button(history, 'HYDRATION_CARD.HISTORY_BACK').click();
        }
        redraw(harness);
        expect(history.isConnected).toBe(false);
        expect(document.activeElement).toBe(opener);
        expect(refreshSnapshot).toHaveBeenCalledOnce();
        http.expectNone(request => request.method === 'DELETE');
        opener.click();
        redraw(harness);
        const reopened = element(harness, HYDRATION_HISTORY);
        expect(reopened.querySelectorAll('.hydration-history__entry')).toHaveLength(0);
        expect(reopened.textContent).toContain('HYDRATION_CARD.HISTORY_EMPTY');
        http.verify();
    });

    it('deletes one portion immediately in place and restores the original time and amount', async () => {
        useDashboardDay();
        const timestampUtc = utcInstant(new Date().toISOString());
        const kept = { id: entityId<'hydration-entry'>('00000000-0000-4000-8000-000000000001'), timestampUtc, amountMl: 175 };
        const removed = { id: entityId<'hydration-entry'>('00000000-0000-4000-8000-000000000002'), timestampUtc, amountMl: 325 };
        const snapshot = { ...makeSnapshot(), hydrationHistory: { entries: [kept, removed], hasMore: false } };
        const { harness, readSnapshot, refreshSnapshot } = await renderDashboardAsync(snapshot, null, { realHydration: true });
        const http = TestBed.inject(HttpTestingController);
        onTestFinished(() => {
            http.verify();
        });
        button(element(harness, HYDRATION_TILE), 'HYDRATION_CARD.OPEN_DETAILS').click();
        redraw(harness);
        const history = element(harness, HYDRATION_HISTORY);
        requiredItem(history.querySelectorAll<HTMLButtonElement>('.hydration-history__action button'), 1).click();
        redraw(harness);
        expect(history.querySelector('.hydration-history__total')?.textContent).toContain('175');
        expect(history.querySelector('.hydration-history__save')).toBeNull();
        expect(history.isConnected).toBe(true);
        const deletion = http.expectOne({ method: 'DELETE', url: `${environment.apiUrls.hydration}/${removed.id}` });
        expect(refreshSnapshot).not.toHaveBeenCalled();
        refreshSnapshot.mockReturnValueOnce(
            of({
                ...snapshot,
                hydration: { dateUtc: calendarDate(DASHBOARD_DATE), totalMl: kept.amountMl, goalMl: 2000 },
                hydrationHistory: { entries: [kept], hasMore: false },
            }),
        );
        deletion.flush(null, { status: 204, statusText: 'No Content' });
        redraw(harness);
        expect(refreshSnapshot).toHaveBeenCalledOnce();
        expect(refreshSnapshot.mock.lastCall?.[0].date).toEqual(requiredItem(readSnapshot.mock.calls, 0)[0].date);
        expect(element(harness, `${HYDRATION_TILE} [role="progressbar"]`).getAttribute('aria-valuenow')).toBe('175');
        button(history, 'HYDRATION_CARD.HISTORY_RESTORE').click();
        const restore = http.expectOne({ method: 'POST', url: environment.apiUrls.hydration });
        expect(restore.request.body).toEqual({ timestampUtc, amountMl: removed.amountMl });
        const restored = { ...removed, id: entityId<'hydration-entry'>('00000000-0000-4000-8000-000000000003') };
        refreshSnapshot.mockReturnValueOnce(of({ ...snapshot, hydrationHistory: { entries: [kept, restored], hasMore: false } }));
        restore.flush(restored);
        redraw(harness);
        expect(history.isConnected).toBe(true);
        expect(history.querySelector('.hydration-history__total')?.textContent).toContain('500');
        expect(history.querySelectorAll('.hydration-history__action--restore')).toHaveLength(0);
    });
});

describe('Dashboard inline hydration history localization', () => {
    it('updates the labels and amounts in place when the app language changes', async () => {
        useDashboardDay();
        const timestampUtc = utcInstant('2026-05-18T08:15:00Z');
        const totalMl = 1500;
        const amountMl = 1250;
        const snapshot: DashboardSnapshot = {
            ...makeSnapshot(),
            hydration: { dateUtc: calendarDate(DASHBOARD_DATE), totalMl, goalMl: 2000 },
            hydrationHistory: {
                entries: [{ id: entityId<'hydration-entry'>('00000000-0000-4000-8000-000000000001'), timestampUtc, amountMl }],
                hasMore: false,
            },
        };
        const { harness, readSnapshot } = await renderDashboardAsync(snapshot);
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { HYDRATION_CARD: { HISTORY_TODAY: 'Water today', EDIT_GOAL: 'Edit water goal' } }, true);
        translate.setTranslation('ru', { HYDRATION_CARD: { HISTORY_TODAY: 'Вода за сегодня', EDIT_GOAL: 'Настроить цель по воде' } }, true);
        await firstValueFrom(translate.use('en'));

        button(element(harness, HYDRATION_TILE), 'HYDRATION_CARD.OPEN_DETAILS').click();
        redraw(harness);
        const history = element(harness, HYDRATION_HISTORY);
        const english = readHydrationHistory(history);
        expect(english.title).toContain('Water today');
        expect(english.goalAction).toBe('Edit water goal');
        expect(english.total).toContain('1,500');
        expect(english.amount).toContain('1,250');
        expect(english.timestamp).toBe(timestampUtc);

        await firstValueFrom(translate.use('ru'));
        redraw(harness);

        expect(element(harness, HYDRATION_HISTORY)).toBe(history);
        const russian = readHydrationHistory(history);
        expect(russian.title).toContain('Вода за сегодня');
        expect(russian.goalAction).toBe('Настроить цель по воде');
        expect(russian.total).toContain('1\u00A0500');
        expect(russian.amount).toContain('1\u00A0250');
        expect(russian.timestamp).toBe(timestampUtc);
        expect(readSnapshot).toHaveBeenCalledOnce();
    });
});

function readHydrationHistory(history: Element): {
    title: string | undefined;
    goalAction: string | null | undefined;
    total: string | undefined;
    amount: string | undefined;
    timestamp: string | null | undefined;
} {
    return {
        title: history.querySelector('h3')?.textContent,
        goalAction: history.querySelector('.hydration-history__goal button')?.getAttribute('aria-label'),
        total: history.querySelector('.hydration-history__total')?.textContent,
        amount: history.querySelector('.hydration-history__amount')?.textContent,
        timestamp: history.querySelector('time')?.getAttribute('datetime'),
    };
}

describe('Dashboard inline energy details and goal requests', () => {
    const target = 1950;
    const energyBlock = 'fd-dashboard-tdee-block';
    const apply = 'TDEE_CARD.APPLY';
    const expectedRevision = 'seen-on-dashboard';

    it('shows details within the card without opening a dialog or writing the goal', async () => {
        const { harness, dialogs, updateGoal, refreshSnapshot } = await renderDashboardAsync(dashboardSnapshotWithTdee(target));
        const open = vi.spyOn(dialogs, 'open');
        const card = element(harness, energyBlock);
        const details = element(harness, `${energyBlock} .tdee-card__details button`);
        expect(details.getAttribute('aria-expanded')).toBe('false');
        details.click();
        redraw(harness);
        expect(card.querySelector('.tdee-card__details button[aria-expanded="true"]')).toBeInstanceOf(HTMLButtonElement);
        expect(card.querySelector('.tdee-card__tracking')).toBeInstanceOf(HTMLElement);
        expect(open).not.toHaveBeenCalled();
        expect(updateGoal).not.toHaveBeenCalled();
        expect(refreshSnapshot).not.toHaveBeenCalled();
    });

    it('cancels the card request on route departure without showing its failure on the next page', async () => {
        const { harness, updateGoal, readSnapshot, refreshSnapshot } = await renderDashboardAsync(dashboardSnapshotWithTdee(target));
        const toastError = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        const saving = new Subject<GoalsResponse | null>();
        updateGoal.mockReturnValueOnce(saving);
        const card = element(harness, energyBlock);
        const readsBefore = readSnapshot.mock.calls.length;
        element(harness, `${energyBlock} .tdee-balance__goal button`).click();
        redraw(harness);
        button(card, apply).click();
        redraw(harness);
        expect(updateGoal).toHaveBeenCalledExactlyOnceWith({ dailyCalorieTarget: target, expectedRevision });
        expect(saving.observed).toBe(true);
        expect(button(card, apply).disabled).toBe(true);

        await harness.navigateByUrl(OTHER_URL, OtherPageComponent);
        await harness.fixture.whenStable();
        expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toBe('Another page');
        expect(saving.observed).toBe(false);
        expect(readSnapshot).toHaveBeenCalledTimes(readsBefore);
        expect(refreshSnapshot).not.toHaveBeenCalled();
        expect(toastError).not.toHaveBeenCalled();
    });

    it('submits a recommendation once, then uses the refreshed goal in the overview', async () => {
        const snapshot = dashboardSnapshotWithTdee(target);
        const insight = snapshot.tdeeInsight;
        if (insight === null || insight === undefined) {
            throw new Error('Expected the initial TDEE recommendation');
        }
        const { harness, updateGoal, refreshSnapshot } = await renderDashboardAsync(snapshot);
        const saving = new Subject<GoalsResponse | null>();
        updateGoal.mockReturnValueOnce(saving);
        refreshSnapshot.mockReturnValueOnce(
            of({ ...snapshot, dailyGoal: target, tdeeInsight: { ...insight, currentCalorieTarget: target } }),
        );
        const card = element(harness, energyBlock);
        element(harness, `${energyBlock} .tdee-balance__goal button`).click();
        redraw(harness);
        button(card, apply).click();
        redraw(harness);
        expect(saving.observed).toBe(true);
        const pending = button(card, apply);
        expect(pending.disabled).toBe(true);
        pending.click();
        expect(updateGoal).toHaveBeenCalledExactlyOnceWith({ dailyCalorieTarget: target, expectedRevision });

        saving.next({ dailyCalorieTarget: target, calorieCyclingEnabled: false });
        saving.complete();
        await vi.waitFor(() => {
            redraw(harness);
            expect(refreshSnapshot).toHaveBeenCalledOnce();
            expect(element(harness, `${energyBlock} .tdee-balance__goal button`).textContent).toContain(target.toLocaleString('en'));
        });
        expect(saving.observed).toBe(false);
        element(harness, `${energyBlock} .tdee-balance__goal button`).click();
        redraw(harness);
        expect(card.querySelector('.tdee-card__calculated-goal')).toBeNull();
        expect(updateGoal).toHaveBeenCalledOnce();
    });
});

function dashboardSnapshotWithTdee(target: number): DashboardSnapshot {
    const snapshot = makeSnapshot();
    return {
        ...snapshot,
        dashboardLayout: { web: ['summary', 'tdee'], mobile: ['summary', 'tdee'] },
        tdeeInsight: {
            goalsRevision: 'seen-on-dashboard',
            estimatedTdee: 2300,
            adaptiveTdee: null,
            bmr: null,
            suggestedCalorieTarget: target,
            currentCalorieTarget: snapshot.dailyGoal,
            weightTrendPerWeek: null,
            confidence: 'low',
            dataDaysUsed: 0,
            goalAdjustmentHint: null,
        },
    };
}

describe('Mounted Dashboard route changes', () => {
    const anotherDashboardDay = '/dashboard?date=2026-05-17';

    it('resets summary selection on day changes and cancels an unfinished dashboard read on departure', async () => {
        const { harness, router, readSnapshot, refreshSnapshot } = await renderDashboardAsync(nutritionSnapshot());
        const dashboard = element(harness, '.dashboard');
        button(element(harness, SUMMARY), 'DASHBOARD.DAY_SUMMARY.PULSE_PREVIOUS').click();
        redraw(harness);
        expect(element(harness, CURRENT_MEAL).textContent).toContain('08:15');
        element(harness, CALORIES).click();
        redraw(harness);
        expect(element(harness, INLINE_DETAILS).querySelectorAll('.source')).toHaveLength(1);

        readSnapshot.mockReturnValueOnce(of(nutritionSnapshot('2026-05-17')));
        await harness.navigateByUrl(anotherDashboardDay, DashboardComponent);
        redraw(harness);
        expect(element(harness, '.dashboard')).toBe(dashboard);
        expect(dashboard.querySelector(INLINE_DETAILS)).toBeNull();
        expect(element(harness, CURRENT_MEAL).textContent).toContain('19:45');
        expect(element(harness, CALORIES).getAttribute('aria-pressed')).toBe('false');
        expect(readSnapshot).toHaveBeenCalledTimes(2);

        const pending = new Subject<DashboardSnapshot>();
        readSnapshot.mockReturnValueOnce(pending);
        await router.navigateByUrl(DASHBOARD_URL);
        redraw(harness);
        expect(pending.observed).toBe(true);
        await harness.navigateByUrl(OTHER_URL, OtherPageComponent);
        redraw(harness);
        expect(harness.routeNativeElement?.textContent).toContain('Another page');
        expect(document.querySelector(INLINE_DETAILS)).toBeNull();
        expect(document.querySelector('[role="dialog"]')).toBeNull();
        expect(pending.observed).toBe(false);
        expect(refreshSnapshot).not.toHaveBeenCalled();
    });
});

describe('Dashboard controls with partial data', () => {
    it('offers a hydration goal when the snapshot omits hydration without refetching a cached account', async () => {
        const snapshot = { ...makeSnapshot(), hydration: null };
        const account = { ...savedUser(), dashboardLayout: BASE_LAYOUT };
        const { harness, readAccount, router } = await renderDashboardAsync(snapshot, account);
        const hydration = element(harness, HYDRATION_TILE);
        expect(readAccount).not.toHaveBeenCalled();
        expect(hydration.querySelector('[role="progressbar"]')).toBeNull();
        expect(hydration.querySelector('.hydration-card__total')?.textContent.trim()).toBe('0');
        expect(hydration.querySelector('.hydration-card__vessel')).not.toBeNull();

        const setup = element(harness, `${HYDRATION_TILE} .hydration-card__set-goal button`);
        expect(setup.textContent).toContain('HYDRATION_CARD.GOAL_ACTION');
        setup.click();
        await harness.fixture.whenStable();
        expect(router.url).toBe('/goals');
    });

    it('launches the welcome tour from the toolbar and disables it while arranging cards', async () => {
        useDashboardDay();
        const { harness } = await renderDashboardAsync();
        const dashboard = element(harness, '.dashboard');
        const launch = button(dashboard, 'DASHBOARD.ACTIONS.START_TOUR');
        const start = vi.spyOn(TestBed.inject(FdTourService), 'start').mockReturnValue(true);
        launch.click();
        expect(start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'dashboard-welcome' }), { force: true });
        const steps = requiredItem(start.mock.calls, 0)[0].steps;
        for (const step of steps) {
            expect(dashboard.querySelector(step.target), step.id).toBeInstanceOf(HTMLElement);
        }

        button(dashboard, EDIT_ACTION).click();
        expect(launch.disabled).toBe(false);
        launch.click();
        expect(start).toHaveBeenCalledOnce();
        redraw(harness);
        expect(launch.disabled).toBe(true);
        launch.click();
        expect(start).toHaveBeenCalledOnce();
    });
});

describe('Dashboard cycle setup and aside visibility', () => {
    const cycleOnlyAside: DashboardLayoutSettings = {
        web: ['summary', 'cycle'],
        mobile: ['summary'],
    };

    it('uses the full dashboard width when the account hides its only aside card', async () => {
        const { harness } = await renderDashboardAsync({ ...makeSnapshot(), dashboardLayout: cycleOnlyAside, cycleHidden: true });
        const dashboard = element(harness, '.dashboard');

        expect(dashboard.querySelector('fd-cycle-summary-card')).toBeNull();
        expect(dashboard.querySelector('.dashboard__grid--single')).not.toBeNull();
        const aside = element(harness, '.dashboard__column--aside');
        expect(aside.hidden).toBe(true);
        expect(getComputedStyle(aside).display).toBe('none');
    });

    it('opens cycle tracking from the enabled card even before the first recorded cycle', async () => {
        const { harness, router } = await renderDashboardAsync({ ...makeSnapshot(), dashboardLayout: cycleOnlyAside, cycleHidden: false });
        const card = element(harness, 'fd-cycle-summary-card');

        expect(element(harness, '.dashboard__column--aside').contains(card)).toBe(true);
        expect(element(harness, '.dashboard__grid').classList.contains('dashboard__grid--single')).toBe(false);
        const setup = element(harness, '.cycle-summary-card__setup button');
        expect(setup.textContent).toContain('CYCLE_CARD.NO_DATA_ACTION');
        expect(setup.querySelector('fd-ui-icon[name="chevron_right"][aria-hidden="true"]')).toBeInstanceOf(HTMLElement);
        setup.click();
        await vi.waitFor(() => {
            expect(router.url).toBe('/cycle-tracking');
            expect(harness.routeNativeElement?.textContent).toContain('Another page');
        });
    });
});

function mockDashboardResizeObservers(): Array<{
    observe: Mock<ResizeObserver['observe']>;
    disconnect: Mock<ResizeObserver['disconnect']>;
    resize: (target: Element, width: number) => void;
}> {
    const observers: DashboardResizeObserver[] = [];
    class DashboardResizeObserver implements ResizeObserver {
        public readonly observe = vi.fn<ResizeObserver['observe']>();
        public readonly unobserve = vi.fn<ResizeObserver['unobserve']>();
        public readonly disconnect = vi.fn<ResizeObserver['disconnect']>();

        public constructor(private readonly callback: ResizeObserverCallback) {
            observers.push(this);
        }

        public resize(target: Element, width: number): void {
            this.callback(
                [
                    {
                        target,
                        contentRect: new DOMRect(0, 0, width),
                        borderBoxSize: [],
                        contentBoxSize: [],
                        devicePixelContentBoxSize: [],
                    },
                ],
                this,
            );
        }
    }
    vi.stubGlobal('ResizeObserver', DashboardResizeObserver);
    return observers;
}

describe('Dashboard native layout by viewport width', () => {
    it('keeps web cards in the compact tablet editor and changes the saved set only on viewport resize', async () => {
        const observers = mockDashboardResizeObservers();
        const wideWidth = 1200;
        const narrowWidth = 500;
        const tabletWidth = 820;
        vi.stubGlobal('innerWidth', tabletWidth);
        const originalLayout: DashboardLayoutSettings = {
            web: ['summary', 'hydration'],
            mobile: ['summary', 'nutrition-hidden'],
        };
        const savedLayout: DashboardLayoutSettings = {
            web: originalLayout.web,
            mobile: ['summary', 'hydration', 'nutrition-hidden'],
        };
        const { harness, router, updateLayout, readSnapshot } = await renderDashboardAsync({
            ...makeSnapshot(),
            dashboardLayout: originalLayout,
        });
        const dashboard = element(harness, '.dashboard');
        const resize = observers.find(observer => observer.observe.mock.calls.some(([observed]) => observed === dashboard));
        if (resize === undefined) {
            throw new Error('Expected an observer for the dashboard content');
        }
        updateLayout.mockReturnValueOnce(of({ ...savedUser(), dashboardLayout: savedLayout }));
        resize.resize(dashboard, wideWidth);
        redraw(harness);
        expect(dashboard.querySelector(HYDRATION_TILE)).not.toBeNull();
        expect(dashboard.querySelector('fd-nutrition-weekly-trend-card')).not.toBeNull();

        resize.resize(dashboard, narrowWidth);
        redraw(harness);
        expect(dashboard.querySelector(HYDRATION_TILE)).toBeInstanceOf(HTMLElement);
        button(dashboard, EDIT_ACTION).click();
        redraw(harness);
        expect(element(harness, 'fd-dashboard-edit-hint').textContent).toContain('DASHBOARD.SETTINGS.COMPACT_HINT');
        expect(element(harness, HYDRATION_TILE).getAttribute('aria-pressed')).toBe('true');
        vi.stubGlobal('innerWidth', narrowWidth);
        window.dispatchEvent(new Event('resize'));
        redraw(harness);
        expect(element(harness, 'fd-dashboard-edit-hint').textContent).toContain('DASHBOARD.SETTINGS.MOBILE_HINT');
        const hydration = element(harness, HYDRATION_TILE);
        expect(hydration.getAttribute('aria-pressed')).toBe('false');
        hydration.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, bubbles: true }));
        redraw(harness);
        expect(hydration.getAttribute('aria-pressed')).toBe('true');
        button(dashboard, 'DASHBOARD.SETTINGS.SAVE').click();
        await vi.waitFor(() => {
            redraw(harness);
            expect(button(dashboard, EDIT_ACTION).getAttribute('aria-pressed')).toBe('false');
        });
        expect(updateLayout).toHaveBeenCalledExactlyOnceWith(savedLayout);
        expect(dashboard.querySelector(HYDRATION_TILE)).not.toBeNull();
        expect(dashboard.querySelector('fd-nutrition-weekly-trend-card')).toBeNull();

        vi.stubGlobal('innerWidth', tabletWidth);
        window.dispatchEvent(new Event('resize'));
        redraw(harness);
        expect(dashboard.querySelector('fd-nutrition-weekly-trend-card')).not.toBeNull();
        expect(readSnapshot).toHaveBeenCalledOnce();
        await expect(router.navigateByUrl(OTHER_URL)).resolves.toBe(true);
        expect(resize.disconnect).toHaveBeenCalledOnce();
    });
});

describe('Dashboard meal timeline', () => {
    it('expands one meal at a time, restores focus on close and opens the selected meal from its composition', async () => {
        const { harness, dialogs, readSnapshot } = await renderDashboardAsync(nutritionSnapshot());
        const timeline = element(harness, 'fd-meal-timeline');
        const toggles = timeline.querySelectorAll<HTMLButtonElement>('.meal-entry__toggle');
        const breakfast = requiredItem(toggles, 0);
        const dinner = requiredItem(toggles, 1);
        breakfast.click();
        redraw(harness);
        expect(breakfast.getAttribute('aria-expanded')).toBe('true');
        dinner.click();
        redraw(harness);
        expect(breakfast.getAttribute('aria-expanded')).toBe('false');
        expect(timeline.querySelectorAll('.meal-entry__details')).toHaveLength(1);
        expect(element(harness, '.meal-entry__details').id).toBe(dinner.getAttribute('aria-controls'));
        button(timeline, 'COMMON.CLOSE').click();
        redraw(harness);
        expect(timeline.querySelector('.meal-entry__details')).toBeNull();
        expect(document.activeElement).toBe(dinner);
        expect(document.querySelector('fd-meal-detail')).toBeNull();

        dinner.click();
        redraw(harness);
        const open = vi.spyOn(dialogs, 'open');
        element(harness, '.meal-entry__details > fd-ui-button button').click();
        await findLazyDialogAsync(harness, { selector: 'fd-meal-detail', loadAsync: async () => import('../meals/contracts/meal-detail') });
        expect(open).toHaveBeenCalledOnce();
        expect(open.mock.lastCall?.[1]).toMatchObject({ data: { id: 'dinner' } });
        dialogs.closeAll();
        expect(readSnapshot).toHaveBeenCalledOnce();
    });
});

describe('Dashboard native meal navigation', () => {
    it('shows a historical meal without a recorded slot once and leaves out the current-day placeholders', async () => {
        useDashboardDay();
        const historicalDate = '2026-05-17';
        const meal: Meal = {
            id: entityId<'meal'>('historical-meal-without-slot'),
            date: utcInstant(`${historicalDate}T12:00:00.000Z`),
            mealType: null,
            comment: 'Imported lunch note',
            totalCalories: 300,
            totalProteins: 14,
            totalFats: 8,
            totalCarbs: 35,
            totalFiber: 5,
            totalAlcohol: 0,
            isNutritionAutoCalculated: true,
            items: [],
        };
        const snapshot = {
            ...makeSnapshot(),
            date: historicalDate,
            dateTo: historicalDate,
            meals: { items: [meal], total: 1 },
        };
        const { harness, router, readSnapshot } = await renderDashboardAsync(snapshot, null, {
            startUrl: `/dashboard?date=${historicalDate}`,
        });
        const mealPreview = element(harness, '[data-tour-id="dashboard-meals"]');
        const mealRows = mealPreview.querySelectorAll('fd-meal-timeline-entry');

        expect(mealRows).toHaveLength(1);
        expect(requiredItem(mealRows, 0).textContent).toContain('Imported lunch note');
        expect(mealPreview.querySelector('.meals-preview__placeholder')).toBeNull();
        expect(router.url).toBe(`/dashboard?date=${historicalDate}`);
        expect(readSnapshot).toHaveBeenCalledOnce();
    });

    it('routes an expanded breakfast placeholder to the manual meal editor with its meal slot', async () => {
        useDashboardDay();
        const { harness, router } = await renderDashboardAsync();
        const breakfast = button(dashboardMealSlot(harness, 'BREAKFAST'), 'MEALS_PREVIEW.ADD_TO_MEAL');
        breakfast.click();
        redraw(harness);

        expect(breakfast.hidden).toBe(true);
        expect(breakfast.getAttribute('aria-expanded')).toBe('true');
        const manual = button(element(harness, '.meals-preview__ai-panel:not([hidden])'), 'MEALS_PREVIEW.MANUAL_ACTION');
        expect(document.activeElement).toBe(manual);
        manual.click();
        await vi.waitFor(() => {
            const url = router.parseUrl(router.url);
            expect(url.root.children['primary']?.segments.map(segment => segment.path)).toEqual(['meals', 'add']);
            expect(url.queryParams).toEqual({
                mealType: 'BREAKFAST',
                manual: '1',
                dateFrom: DASHBOARD_DATE,
                dateTo: DASHBOARD_DATE,
                mealAt: new Date(`${DASHBOARD_DATE}T12:00:00`).toISOString(),
            });
        });
    });
});
