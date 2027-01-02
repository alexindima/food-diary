import { Dialog } from '@angular/cdk/dialog';
import { BreakpointObserver } from '@angular/cdk/layout';
import { Location } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { type ComponentFixture, DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FD_UI_DIALOG_HISTORY } from 'fd-ui-kit/dialog/fd-ui-dialog-history';
import { FdUiSelectComponent } from 'fd-ui-kit/select/fd-ui-select';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom, type Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import { NavigationService } from '../../../../services/navigation.service';
import { AiFoodService } from '../../../../shared/api/ai-food.service';
import { UserService } from '../../../../shared/api/user.service';
import { LocalizationService } from '../../../../shared/i18n/localization.service';
import type { FavoriteMeal, Meal, MealOverview } from '../../../../shared/models/meal.data';
import type { PageOf } from '../../../../shared/models/page-of.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { BrowserPerformanceService } from '../../../../shared/platform/browser-performance.service';
import { PRODUCT_LOOKUP } from '../../../products/contracts/product-lookup';
import { RECIPE_LOOKUP } from '../../../recipes/contracts/recipe-lookup';
import { DAILY_NUTRITION } from '../../../statistics/contracts/daily-nutrition';
import { FavoriteMealService } from '../../api/favorite-meal.service';
import { MealService } from '../../api/meal.service';
import { FAVORITE_PRODUCTS, FAVORITE_RECIPES } from '../../contracts/favorite-foods';
import { MealListFacade } from '../../lib/list/meal-list.facade';
import { MealListRouteStateFacade } from '../../lib/list/meal-list-route-state.facade';
import { QuickMealService } from '../../lib/quick/quick-meal.service';
import { MealListComponent } from './meal-list';
import { MealDayMacrosComponent } from './meal-list-sections/meal-day-macros';
import { MealListContentComponent } from './meal-list-sections/meal-list-content/meal-list-content';
import { MealListHistoryComponent } from './meal-list-sections/meal-list-content/meal-list-history';

const profile = signal<{ timeZoneId: string } | null>(null);
const PAGE_LIMIT = 10;
const NEXT_PAGE_INDEX = 1;
const NEXT_PAGE_NUMBER = 2;
const LOCAL_GROUP_YEAR = 2024;
const LOCAL_GROUP_MONTH = 2;
const LOCAL_GROUP_DAY_15 = 15;
const LOCAL_GROUP_DAY_16 = 16;
const MORNING_HOUR = 10;
const AFTERNOON_HOUR = 14;
const CURRENT_YEAR = 2026;
const MAY_MONTH_INDEX = 4;
const MAY_4 = 4;
const MAY_5 = 5;
const MAY_6 = 6;
const LATE_MEAL_HOUR = 22;
const LATE_MEAL_MINUTE = 48;
const HALF_PAST_MIDNIGHT_MINUTES = 30;

type TestContext = {
    component: () => MealListComponent;
    fixture: () => ComponentFixture<MealListComponent>;
    mockMealService: typeof mockMealService;
    mockNavigationService: typeof mockNavigationService;
    mockFdDialogService: typeof mockFdDialogService;
    mockFavoriteMealService: typeof mockFavoriteMealService;
};

function createMockMeal(overrides: Partial<Meal> = {}): Meal {
    return {
        id: entityId<'meal'>('1'),
        date: utcInstant('2024-03-15T10:00:00Z'),
        mealType: 'breakfast',
        comment: null,
        imageUrl: null,
        imageAssetId: null,
        totalCalories: 500,
        totalProteins: 30,
        totalFats: 20,
        totalCarbs: 50,
        totalFiber: 5,
        totalAlcohol: 0,
        isNutritionAutoCalculated: true,
        preMealSatietyLevel: null,
        postMealSatietyLevel: null,
        items: [],
        aiSessions: [],
        ...overrides,
    };
}

function createPageOf(meals: Meal[], page = 1): PageOf<Meal> {
    return {
        data: meals,
        page,
        limit: 0,
        totalPages: 1,
        totalItems: meals.length,
    };
}

function createOverview(meals: Meal[], page = 1): MealOverview {
    return {
        allMeals: createPageOf(meals, page),
        favoriteItems: [],
        favoriteTotalCount: 0,
    };
}

const mockMealService = {
    create: vi.fn().mockReturnValue(of(createMockMeal())),
    queryOverview: vi.fn().mockReturnValue(of(createOverview([]))),
    query: vi.fn().mockReturnValue(of(createPageOf([]))),
    getById: vi.fn().mockReturnValue(of(createMockMeal())),
    repeatSelection: vi.fn(),
    deleteById: vi.fn().mockReturnValue(of(void 0)),
};

const mockNavigationService = {
    navigateToMealAddAsync: vi.fn().mockResolvedValue(true),
    navigateToMealEditAsync: vi.fn().mockResolvedValue(true),
};

const mockDialogRef = {
    afterClosed: vi.fn().mockReturnValue(of(void 0)),
};

const mockFdDialogService = {
    open: vi.fn().mockReturnValue(mockDialogRef),
};

const mockToastService = {
    error: vi.fn(),
};

const mockBreakpointObserver = {
    observe: vi.fn().mockReturnValue(of({ matches: false, breakpoints: {} })),
};

const mockFavoriteMealService = {
    restore: vi.fn().mockReturnValue(of({ id: 'favorite-1', mealId: 'meal-1' })),
    add: vi.fn().mockReturnValue(of({ id: 'favorite-1', mealId: 'meal-1' })),
    getPage: vi.fn().mockReturnValue(of({ totalItems: 0 })),
    remove: vi.fn().mockReturnValue(of(void 0)),
};

const mockAiFoodService = {
    parseFoodText: vi.fn().mockReturnValue(of({ items: [] })),
    calculateNutrition: vi.fn().mockReturnValue(of({ calories: 0, protein: 0, fat: 0, carbs: 0, fiber: 0, alcohol: 0, items: [] })),
};

const mockLocalizationService = {
    getCurrentLanguage: vi.fn().mockReturnValue('en'),
};

describe('MealListComponent', () => {
    let component: MealListComponent;
    let fixture: ComponentFixture<MealListComponent>;

    beforeEach(async () => {
        vi.clearAllMocks();
        profile.set(null);
        mockFdDialogService.open.mockReturnValue(mockDialogRef);
        mockDialogRef.afterClosed.mockReturnValue(of(void 0));
        mockMealService.create.mockReturnValue(of(createMockMeal()));
        mockMealService.queryOverview.mockReturnValue(of(createOverview([])));
        mockMealService.getById.mockReturnValue(of(createMockMeal({ id: entityId<'meal'>('meal-1'), revision: 'saved-revision' })));
        mockMealService.deleteById.mockReturnValue(of(void 0));
        mockFavoriteMealService.getPage.mockReturnValue(of({ totalItems: 0 }));
        mockFavoriteMealService.add.mockReturnValue(of({ id: 'favorite-1', mealId: 'meal-1' }));
        mockFavoriteMealService.remove.mockReturnValue(of(void 0));
        mockToastService.error.mockClear();

        Object.defineProperty(window, 'matchMedia', {
            writable: true,
            value: vi.fn().mockImplementation((query: string) => ({
                matches: false,
                media: query,
                onchange: null,
                addListener: vi.fn(),
                removeListener: vi.fn(),
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
                dispatchEvent: vi.fn(),
            })),
        });

        await TestBed.configureTestingModule({
            deferBlockBehavior: DeferBlockBehavior.Manual,
            imports: [MealListComponent],
            providers: [
                provideTranslateTesting(),
                provideRouter([]),
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: UserService, useValue: { user: profile } },
                { provide: MealService, useValue: mockMealService },
                { provide: NavigationService, useValue: mockNavigationService },
                { provide: FdUiDialogService, useValue: mockFdDialogService },
                { provide: FdUiToastService, useValue: mockToastService },
                { provide: BreakpointObserver, useValue: mockBreakpointObserver },
                { provide: FavoriteMealService, useValue: mockFavoriteMealService },
                { provide: AiFoodService, useValue: mockAiFoodService },
                { provide: LocalizationService, useValue: mockLocalizationService },
            ],
        }).compileComponents();

        fixture = TestBed.createComponent(MealListComponent);
        component = fixture.componentInstance;
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    const context: TestContext = {
        component: () => component,
        fixture: () => fixture,
        mockMealService,
        mockNavigationService,
        mockFdDialogService,
        mockFavoriteMealService,
    };

    registerDiaryRangeTests(context);
    registerDiaryTests(context);
    registerAiSaveNavigationTests(context);
    registerHistoryTests(context);
    registerCalendarTests(context);
    registerDiaryReturnTests(context);
    registerRepeatTests(context);
    registerRepeatOriginTests(context);
    registerRepeatTeardownTests(context);
    registerLoadingTests(context);
    registerNavigationTests(context);
    registerGroupingTests(context);
    registerPlannedGroupingTests(context);
    registerRangeTests(context);
    registerDialogTests(context);
    registerFilterInteractionTests(context);
    registerFavoritesPickerWiringTests(context);
});

function registerLoadingTests(context: TestContext): void {
    describe('loading', () => {
        it('accepts one retry while a meal overview is pending', () => {
            context.mockMealService.queryOverview.mockReturnValueOnce(throwError(() => new Error('Unavailable')));
            const pending = new Subject<MealOverview>();
            context.mockMealService.queryOverview.mockReturnValueOnce(pending);
            const fixture = context.fixture();
            fixture.detectChanges();

            const content = fixture.debugElement.query(By.directive(MealListContentComponent));
            const retry = content.injector.get(MealListContentComponent).retry;
            retry.emit();
            TestBed.tick();
            retry.emit();
            TestBed.tick();

            expect(context.mockMealService.queryOverview).toHaveBeenCalledTimes(NEXT_PAGE_NUMBER);
            expect(pending.observed).toBe(true);
            const meal = createMockMeal();
            pending.next(createOverview([meal]));
            pending.complete();
            expect(context.component()['mealData'].items()).toEqual([meal]);
        });

        it('should load overview on init', () => {
            const meals = [createMockMeal()];
            context.mockMealService.queryOverview.mockReturnValue(of(createOverview(meals)));

            context.fixture().detectChanges();

            expect(context.mockMealService.queryOverview).toHaveBeenCalledWith(
                1,
                PAGE_LIMIT,
                expect.objectContaining({
                    groupByDay: true,
                    diaryDate: expect.any(String) as string,
                    stripStart: expect.any(String) as string,
                    timeZoneId: expect.any(String) as string,
                }),
                { limit: 0, include: true },
            );
        });

        it('should expose load errors for retry state', () => {
            context.mockMealService.queryOverview.mockReturnValue(throwError(() => new Error('Network error')));

            context.component()['reloadCurrentPage']();
            TestBed.tick();

            expect(context.component()['errorKey']()).toBe('ERRORS.LOAD_FAILED_TITLE');
            expect(context.component()['mealData'].isLoading()).toBe(false);
            expect(context.component()['mealData'].items()).toEqual([]);
        });
    });
}

function registerNavigationTests(context: TestContext): void {
    describe('navigation', () => {
        it('should navigate to add meal', async () => {
            await context.component()['goToMealAddAsync']();

            expect(context.mockNavigationService.navigateToMealAddAsync).toHaveBeenCalled();
        });

        it('should handle page change', () => {
            context.fixture().detectChanges();
            setPageContainerScrollMock(context.fixture());

            const meals = [createMockMeal()];
            context.mockMealService.queryOverview.mockReturnValue(of(createOverview(meals, NEXT_PAGE_NUMBER)));

            context.component()['onPageChange'](NEXT_PAGE_INDEX);
            TestBed.tick();

            expect(context.component()['currentPageIndex']()).toBe(NEXT_PAGE_INDEX);
            expect(context.mockMealService.queryOverview).toHaveBeenCalledWith(NEXT_PAGE_NUMBER, PAGE_LIMIT, expect.any(Object), {
                limit: 0,
                include: false,
            });
        });
    });
}

function registerGroupingTests(context: TestContext): void {
    describe('grouping', () => {
        it.each([
            { goal: 2000, expected: '2500/2000' },
            { goal: null, expected: '2500' },
        ])('groups meals by date with calorie goal $goal', ({ goal, expected }) => {
            const meal1 = createMockMeal({
                id: entityId<'meal'>('1'),
                date: utcInstant(new Date(LOCAL_GROUP_YEAR, LOCAL_GROUP_MONTH, LOCAL_GROUP_DAY_15, MORNING_HOUR).toISOString()),
            });
            const meal2 = createMockMeal({
                id: entityId<'meal'>('2'),
                date: utcInstant(new Date(LOCAL_GROUP_YEAR, LOCAL_GROUP_MONTH, LOCAL_GROUP_DAY_15, AFTERNOON_HOUR).toISOString()),
            });
            const meal3 = createMockMeal({
                id: entityId<'meal'>('3'),
                date: utcInstant(new Date(LOCAL_GROUP_YEAR, LOCAL_GROUP_MONTH, LOCAL_GROUP_DAY_16, MORNING_HOUR).toISOString()),
            });

            context.mockMealService.queryOverview.mockReturnValue(
                of({
                    ...createOverview([meal1, meal2, meal3]),
                    daySummaries: [{ date: '2024-03-15', totalCalories: 2500, mealCount: 8, calorieGoal: goal }],
                }),
            );
            context.component()['reloadCurrentPage']();
            TestBed.tick();

            const grouped = context.component()['groupedMeals']();
            expect(grouped).toHaveLength(NEXT_PAGE_NUMBER);

            const march16Group = grouped.find(
                g =>
                    g.date.getFullYear() === LOCAL_GROUP_YEAR &&
                    g.date.getMonth() === LOCAL_GROUP_MONTH &&
                    g.date.getDate() === LOCAL_GROUP_DAY_16,
            );
            const march15Group = grouped.find(
                g =>
                    g.date.getFullYear() === LOCAL_GROUP_YEAR &&
                    g.date.getMonth() === LOCAL_GROUP_MONTH &&
                    g.date.getDate() === LOCAL_GROUP_DAY_15,
            );
            expect(march16Group).toBeDefined();
            expect(march15Group).toBeDefined();
            expect(march15Group?.items.length).toBe(NEXT_PAGE_NUMBER);
            expect(march15Group?.totalCalories?.replaceAll(/[^0-9/]/g, '')).toBe(expected);
            expect(march16Group?.totalCalories).toBeUndefined();
            expect(march16Group?.items.length).toBe(1);
        });

        it('should group meals by local calendar date instead of UTC date', () => {
            const lateMeal = createMockMeal({
                id: entityId<'meal'>('1'),
                date: utcInstant(new Date(CURRENT_YEAR, MAY_MONTH_INDEX, MAY_4, LATE_MEAL_HOUR, LATE_MEAL_MINUTE).toISOString()),
            });
            const afterMidnightMeal = createMockMeal({
                id: entityId<'meal'>('2'),
                date: utcInstant(new Date(CURRENT_YEAR, MAY_MONTH_INDEX, MAY_5, 0, HALF_PAST_MIDNIGHT_MINUTES).toISOString()),
            });

            context.mockMealService.queryOverview.mockReturnValue(of(createOverview([afterMidnightMeal, lateMeal])));
            context.component()['reloadCurrentPage']();
            TestBed.tick();

            const grouped = context.component()['groupedMeals']();
            expect(grouped).toHaveLength(NEXT_PAGE_NUMBER);
            const newerGroup = requiredItem(grouped, 0);
            const olderGroup = requiredItem(grouped, 1);
            expect(newerGroup.date.getFullYear()).toBe(CURRENT_YEAR);
            expect(newerGroup.date.getMonth()).toBe(MAY_MONTH_INDEX);
            expect(newerGroup.date.getDate()).toBe(MAY_5);
            expect(newerGroup.items).toEqual([afterMidnightMeal]);
            expect(olderGroup.date.getDate()).toBe(MAY_4);
            expect(olderGroup.items).toEqual([lateMeal]);
        });
    });
}

function registerPlannedGroupingTests(context: TestContext): void {
    describe('planned grouping', () => {
        it('refreshes the current diary day and its goals at local midnight', () => {
            vi.useFakeTimers({ toFake: ['Date'] });
            vi.setSystemTime(new Date(CURRENT_YEAR, MAY_MONTH_INDEX, MAY_5, MORNING_HOUR));
            document.dispatchEvent(new Event('visibilitychange'));
            const currentMeal = createMockMeal({
                id: entityId<'meal'>('current-meal'),
                date: utcInstant(new Date(CURRENT_YEAR, MAY_MONTH_INDEX, MAY_5, AFTERNOON_HOUR).toISOString()),
            });
            const laterFutureMeal = createMockMeal({
                id: entityId<'meal'>('later-future-meal'),
                date: utcInstant(new Date(CURRENT_YEAR, MAY_MONTH_INDEX, MAY_6, AFTERNOON_HOUR).toISOString()),
            });
            const nearerFutureMeal = createMockMeal({
                id: entityId<'meal'>('nearer-future-meal'),
                date: utcInstant(new Date(CURRENT_YEAR, MAY_MONTH_INDEX, MAY_6, MORNING_HOUR).toISOString()),
            });

            context.mockMealService.queryOverview.mockReturnValue(of(createOverview([laterFutureMeal, currentMeal, nearerFutureMeal])));
            context.component()['reloadCurrentPage']();
            TestBed.tick();

            expect(context.component()['groupedMeals']()).toHaveLength(1);
            expect(requiredItem(context.component()['groupedMeals'](), 0).items).toEqual([currentMeal]);
            expect(requiredItem(context.component()['groupedMeals'](), 0).dateLabel).toContain('MEAL_LIST.TODAY');
            expect(context.component()['plannedGroups']()).toHaveLength(1);
            expect(requiredItem(context.component()['plannedGroups'](), 0).items).toEqual([nearerFutureMeal, laterFutureMeal]);

            vi.setSystemTime(new Date(CURRENT_YEAR, MAY_MONTH_INDEX, MAY_6));
            document.dispatchEvent(new Event('visibilitychange'));
            TestBed.tick();

            expect(context.component()['plannedGroups']()).toHaveLength(0);
            const groups = context.component()['groupedMeals']();
            expect(requiredItem(groups, 0).items).toEqual([laterFutureMeal, nearerFutureMeal]);
            expect(requiredItem(groups, 0).dateLabel).toContain('MEAL_LIST.TODAY');
            expect(requiredItem(groups, 1).dateLabel).not.toContain('MEAL_LIST.TODAY');
            expect(context.mockMealService.queryOverview).toHaveBeenCalledTimes(2);
            expect(context.mockMealService.queryOverview).toHaveBeenLastCalledWith(
                1,
                PAGE_LIMIT,
                expect.objectContaining({ diaryDate: '2026-05-06' }),
                expect.anything(),
            );
            expect(context.mockMealService.query).not.toHaveBeenCalled();
        });
    });
}

function registerRangeTests(context: TestContext): void {
    describe('date range', () => {
        it('should query selected date range using local day boundaries', () => {
            const start = new Date(CURRENT_YEAR, MAY_MONTH_INDEX, MAY_5);
            const end = new Date(CURRENT_YEAR, MAY_MONTH_INDEX, MAY_6);

            context.component()['searchModel'].update(value => ({ ...value, dateRange: { start, end } }));
            context.mockMealService.queryOverview.mockClear();

            context.component()['reloadCurrentPage']();
            TestBed.tick();

            expect(context.mockMealService.queryOverview).toHaveBeenCalledWith(
                1,
                PAGE_LIMIT,
                expect.objectContaining({
                    groupByDay: true,
                    dateFrom: new Date(CURRENT_YEAR, MAY_MONTH_INDEX, MAY_5, 0, 0, 0, 0).toISOString(),
                    dateTo: new Date(CURRENT_YEAR, MAY_MONTH_INDEX, MAY_6 + 1).toISOString(),
                    dateToExclusive: true,
                }),
                { limit: 0, include: false },
            );
        });
    });
}

function registerDialogTests(context: TestContext): void {
    describe('dialogs', () => {
        it('should open meal details dialog', async () => {
            const meal = createMockMeal();

            await context.component()['openMealDetailsAsync'](meal);

            expect(context.mockFdDialogService.open).toHaveBeenCalled();
        });
    });
}

function setPageContainerScrollMock(fixture: ComponentFixture<MealListComponent>, throwOnMissing = false): void {
    const host = fixture.nativeElement as HTMLElement;
    const containerEl = host.querySelector<HTMLElement>('[fdpagecontainer]');
    if (containerEl === null) {
        if (throwOnMissing) {
            throw new Error('Expected page container to exist.');
        }
        return;
    }

    containerEl.scrollIntoView = vi.fn();
}

function createFavorite(overrides: Partial<FavoriteMeal> = {}): FavoriteMeal {
    return {
        id: entityId<'favorite-meal'>('favorite-1'),
        mealId: entityId<'meal'>('meal-1'),
        mealRevision: 'saved-revision',
        name: null,
        createdAtUtc: utcInstant('2026-05-04T20:00:00Z'),
        mealDate: utcInstant('2026-05-04T20:00:00Z'),
        mealType: null,
        totalCalories: 100,
        totalProteins: 1,
        totalFats: 1,
        totalCarbs: 1,
        itemCount: 1,
        ...overrides,
    };
}

@Component({ template: '<h1>Statistics</h1>' })
class DiaryDestinationTestPage {}

describe('Meal diary detail navigation', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('opens manual entry on the single day selected in the diary', async () => {
        const query = 'dateFrom=2026-12-22&dateTo=2026-12-22';
        const { harness } = await renderMealDiaryAsync({}, [], `/meals?${query}`);
        for (const block of await harness.fixture.getDeferBlocks()) {
            await block.render(DeferBlockState.Complete);
        }
        harness.detectChanges();
        const route = harness.routeNativeElement;
        if (route === null) {
            throw new Error('Meal diary was not rendered');
        }
        requireButton(route, 'button[aria-label="AI_INPUT_BAR.MANUAL_ACTION"]').click();

        await vi.waitFor(() => {
            expect(TestBed.inject(Router).url).toBe(`/meals/add?${query}&manual=1`);
        });
    });

    it('dismisses the open detail overlay when navigation removes the diary page', async () => {
        const { harness, mealService } = await openRenderedMealDetailsAsync();

        await harness.navigateByUrl('/statistics', DiaryDestinationTestPage);

        expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toBe('Statistics');
        expect(document.querySelector('fd-meal-detail')).toBeNull();
        expect(mealService.queryOverview).toHaveBeenCalledTimes(1);
        expect(mealService.repeatSelection).not.toHaveBeenCalled();
        expect(mealService.deleteById).not.toHaveBeenCalled();
    });

    it('dismisses a pending delete confirmation when navigation removes the diary page', async () => {
        const { harness, mealService } = await openRenderedMealDetailsAsync();
        clickDetailAction('fd-meal-detail', 'MEAL_DETAIL.DELETE_BUTTON');
        harness.detectChanges();
        expect(document.querySelector('fd-confirm-delete-dialog')).not.toBeNull();

        await harness.navigateByUrl('/statistics', DiaryDestinationTestPage);

        expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toBe('Statistics');
        expect(document.querySelector('fd-meal-detail')).toBeNull();
        expect(document.querySelector('fd-confirm-delete-dialog')).toBeNull();
        expect(mealService.deleteById).not.toHaveBeenCalled();
    });
});

describe('Meal diary rendered detail actions', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('opens the editor with the same local diary day and filters from the details dialog', async () => {
        const query = 'dateFrom=2024-03-15&dateTo=2024-03-15&mealTypes=BREAKFAST&hasImage=false';
        const { meal } = await openRenderedMealDetailsAsync({}, `/meals?${query}`);
        clickDetailAction('fd-meal-detail', 'MEAL_DETAIL.EDIT_BUTTON');

        await vi.waitFor(() => {
            expect(TestBed.inject(Router).url).toBe(`/meals/${meal.id}/edit?${query}`);
        });
    });

    it('keeps the filtered diary after cancel and reloads the same local day after confirming deletion', async () => {
        const url = '/meals?dateFrom=2024-03-15&dateTo=2024-03-15&mealTypes=BREAKFAST&hasImage=false';
        const { harness, meal, mealService } = await openRenderedMealDetailsAsync({}, url);
        clickDetailAction('fd-meal-detail', 'MEAL_DETAIL.DELETE_BUTTON');
        harness.detectChanges();
        clickDetailAction('fd-confirm-delete-dialog', 'CONFIRM_DELETE.CANCEL');
        harness.detectChanges();
        expect(document.querySelector('fd-meal-detail')).not.toBeNull();
        expect(mealService.deleteById).not.toHaveBeenCalled();
        expect(TestBed.inject(Router).url).toBe(url);

        mealService.queryOverview.mockReturnValueOnce(of(createOverview([])));
        clickDetailAction('fd-meal-detail', 'MEAL_DETAIL.DELETE_BUTTON');
        harness.detectChanges();
        clickDetailAction('fd-confirm-delete-dialog', 'CONFIRM_DELETE.CONFIRM');
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(harness.routeNativeElement?.querySelector('fd-meal-card')).toBeNull();
        });
        expect(document.querySelector('fd-meal-detail')).toBeNull();
        expect(mealService.deleteById).toHaveBeenCalledExactlyOnceWith(meal.id, meal.revision);
        expect(TestBed.inject(Router).url).toBe(url);
        expect(mealService.queryOverview).toHaveBeenLastCalledWith(
            1,
            PAGE_LIMIT,
            expect.objectContaining({
                groupByDay: true,
                dateFrom: new Date('2024-03-15T00:00:00').toISOString(),
                dateTo: new Date('2024-03-16T00:00:00').toISOString(),
                dateToExclusive: true,
                mealTypes: 'BREAKFAST',
                hasImage: false,
            }),
            expect.anything(),
        );
    });
});

describe('Meal diary single meal repeat', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('refreshes the diary and scrolls after repeating the open meal, then refreshes again after undo', async () => {
        const { harness, meal, mealService } = await openRenderedMealDetailsAsync();
        const list = harness.routeNativeElement?.querySelector<HTMLElement>('.meal-list');
        if (list === null || list === undefined) {
            throw new Error('Diary container was not rendered');
        }
        const scroll = vi.fn();
        list.scrollIntoView = scroll;
        const repeated = createMockMeal({ id: entityId<'meal'>('repeated-meal'), comment: 'Repeated meal' });
        mealService.queryOverview.mockImplementationOnce((_page, _limit, filters) => emptyRepeatPreview(filters.diaryDate));
        const details = document.querySelector('fd-meal-detail');
        clickDetailAction('fd-meal-detail', 'MEAL_DETAIL.REPEAT_BUTTON');
        await waitForRepeatAsync(harness);
        expect(document.querySelector('fd-meal-detail')).toBe(details);
        expect(mealService.repeatSelection).not.toHaveBeenCalled();
        mealService.queryOverview.mockReturnValue(of(createOverview([meal, repeated])));
        const undoWindow = 30_000;
        const deadline = TestBed.inject(BrowserPerformanceService).now() + undoWindow;
        mealService.repeatSelection.mockReturnValueOnce(of({ count: 1, undoDeadlineMs: deadline, undoToken: 'new-meal' }));
        clickDetailAction('fd-meal-repeat-dialog', 'MEAL_REPEAT.SAVE');

        await vi.waitFor(() => {
            harness.detectChanges();
            expect(harness.routeNativeElement?.querySelectorAll('fd-meal-card')).toHaveLength(2);
            expect(scroll).toHaveBeenCalledOnce();
        });
        expect(mealService.repeatSelection).toHaveBeenCalledExactlyOnceWith(
            meal.id,
            expect.objectContaining({ servings: 1, expectedRevision: meal.revision }),
            expect.any(String),
        );
        const diaryReads = mealService.queryOverview.mock.calls.filter(([, limit]) => limit === PAGE_LIMIT);
        expect(diaryReads).toHaveLength(2);

        const toasts = TestBed.inject(FdUiToastService);
        const confirmation = requiredItem(toasts.toasts(), 0);
        mealService.queryOverview.mockReturnValue(of(createOverview([meal])));
        toasts.triggerAction(confirmation.id);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(harness.routeNativeElement?.querySelectorAll('fd-meal-card')).toHaveLength(1);
        });
        expect(mealService.undoRepeatedDay).toHaveBeenCalledExactlyOnceWith('new-meal');
        expect(scroll).toHaveBeenCalledOnce();
    });
});

describe('Meal diary rendered favorite update', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('updates the diary favorite button after the detail save completes and the dialog closes', async () => {
        const { harness, meal, mealService, favoriteService } = await openRenderedMealDetailsAsync();
        const pending = new Subject<FavoriteMeal>();
        const favorite = createFavorite({ mealId: meal.id });
        favoriteService.add.mockReturnValueOnce(pending);
        const save = requireButton(document, 'fd-meal-detail button[aria-label="MEAL_DETAIL.ADD_FAVORITE"]');
        save.click();
        harness.detectChanges();
        expect(save.disabled).toBe(true);
        expect(favoriteService.add).toHaveBeenCalledExactlyOnceWith(meal.id);

        const saved = { ...meal, isFavorite: true, favoriteMealId: favorite.id };
        mealService.queryOverview.mockReturnValueOnce(of({ ...createOverview([saved]), favoriteItems: [favorite], favoriteTotalCount: 1 }));
        pending.next(favorite);
        pending.complete();
        harness.detectChanges();
        expect(save.getAttribute('aria-label')).toBe('MEAL_DETAIL.REMOVE_FAVORITE');
        requireButton(document, 'fd-meal-detail button[aria-label="COMMON.CLOSE"]').click();

        await vi.waitFor(() => {
            harness.detectChanges();
            expect(
                harness.routeNativeElement?.querySelector('fd-meal-card button[aria-label^="MEAL_DETAIL.REMOVE_FAVORITE"]'),
            ).toBeInstanceOf(HTMLButtonElement);
        });
        expect(document.querySelector('fd-meal-detail')).toBeNull();
        expect(mealService.queryOverview).toHaveBeenLastCalledWith(
            1,
            PAGE_LIMIT,
            expect.objectContaining({ diaryDate: expect.any(String) as string, groupByDay: true }),
            expect.objectContaining({ include: true }),
        );
    });
});

describe('Meal diary stale favorite recovery', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('clears a stale favorite star when the lookup page contains only a different meal', async () => {
        const { harness, meal, favoriteService, mealService } = await openRenderedMealDetailsAsync({
            isFavorite: true,
            favoriteMealId: null,
        });
        const otherFavorite = createFavorite({ mealId: entityId<'meal'>('other-favorite-meal') });
        favoriteService.getLookupPage.mockReturnValueOnce(of([otherFavorite]));
        mealService.queryOverview.mockReturnValueOnce(
            of({
                ...createOverview([{ ...meal, isFavorite: false }]),
                favoriteItems: [otherFavorite],
                favoriteTotalCount: 1,
            }),
        );
        const remove = requireButton(document, 'fd-meal-detail button[aria-label^="MEAL_DETAIL.REMOVE_FAVORITE"]');
        remove.click();
        harness.detectChanges();

        expect(favoriteService.getLookupPage).toHaveBeenCalledOnce();
        expect(favoriteService.remove).not.toHaveBeenCalled();
        expect(remove.getAttribute('aria-label')).toBe('MEAL_DETAIL.ADD_FAVORITE');
        requireButton(document, 'fd-meal-detail button[aria-label="COMMON.CLOSE"]').click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(harness.routeNativeElement?.querySelector('fd-meal-card button[aria-label^="MEAL_DETAIL.ADD_FAVORITE"]')).toBeInstanceOf(
                HTMLButtonElement,
            );
        });
        expect(document.querySelector('fd-meal-detail')).toBeNull();
        expect(mealService.queryOverview).toHaveBeenCalledTimes(2);
    });
});

describe('Meal diary favorite repeat recovery', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('keeps the original type despite the current morning clock after a failed read or cancelled repeat and scrolls after success', async () => {
        const now = new Date('2026-05-04T08:00:00');
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(now);
        const diary = await renderMealDiaryAsync({ mealType: 'DINNER' });
        const { harness, meal, mealService } = diary;
        const favorite = createFavorite({ mealId: meal.id, name: 'Saved dinner', mealType: 'DINNER' });
        const repeated = createMockMeal({ id: entityId<'meal'>('repeated-favorite'), mealType: 'DINNER' });
        mealService.getById.mockReturnValueOnce(of(null));
        const picker = await openRenderedFavoritesPickerAsync(diary, favorite);
        const list = harness.routeNativeElement?.querySelector<HTMLElement>('.meal-list');
        if (!(list instanceof HTMLElement)) {
            throw new Error('Expected the rendered meal diary');
        }
        const scroll = vi.fn();
        list.scrollIntoView = scroll;
        requireButton(picker, '.repeat').click();
        harness.detectChanges();
        expect(picker.querySelector('[role="alert"]')?.textContent).toBe('MEAL_FAVORITES.ADD_ERROR');
        expect(picker.querySelector('.meal strong')?.textContent).toContain('Saved dinner');
        expect(mealService.queryOverview).toHaveBeenCalledOnce();
        expect(scroll).not.toHaveBeenCalled();

        mealService.queryOverview.mockImplementation((_page, _limit, filters) => emptyRepeatPreview(filters.diaryDate));
        const openRepeatAsync = async (): Promise<void> => {
            requireButton(picker, '.repeat').click();
            await waitForRepeatAsync(harness);
        };
        await openRepeatAsync();
        requireButton(document, 'fd-meal-detail button[aria-label="COMMON.CLOSE"]').click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(document.querySelector('fd-meal-detail')).toBeNull();
            expect(picker.isConnected).toBe(true);
            expect(picker.querySelector('[role="alert"]:not([hidden])')).toBeNull();
        });
        expect(picker.querySelector('.meal strong')?.textContent).toContain('Saved dinner');
        expect(mealService.repeatSelection).not.toHaveBeenCalled();
        await openRepeatAsync();
        mealService.queryOverview.mockReturnValue(of(createOverview([meal, repeated])));
        clickDetailAction('fd-meal-repeat-dialog', 'MEAL_REPEAT.SAVE');
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(picker.isConnected).toBe(false);
            expect(list.querySelectorAll('fd-meal-card')).toHaveLength(2);
        });
        expect(mealService.repeatSelection).toHaveBeenCalledExactlyOnceWith(
            meal.id,
            expect.objectContaining({ mealType: 'DINNER', servings: 1, expectedRevision: favorite.mealRevision }),
            expect.any(String),
        );
        expect(scroll).toHaveBeenCalledOnce();
    });
});

describe('Meal diary favorite undo ownership', () => {
    afterEach(() => {
        TestBed.inject(FdUiDialogService).closeAll();
        vi.unstubAllGlobals();
    });

    it('announces a failed undo and restores the same favorite on retry', async () => {
        const favorite = createFavorite({ name: 'Saved breakfast' });
        const diary = await renderMealDiaryAsync({ id: favorite.mealId, isFavorite: true, favoriteMealId: favorite.id }, [favorite]);
        const { harness, favoriteService } = diary;
        favoriteService.remove.mockReturnValueOnce(of(undefined));
        favoriteService.restore.mockReturnValueOnce(throwError(() => new Error('Restore unavailable'))).mockReturnValueOnce(of(favorite));
        const picker = await openRenderedFavoritesPickerAsync(diary, favorite);
        const badge = (): Element | null | undefined =>
            harness.routeNativeElement?.querySelector('.meal-list__favorite-count:not([hidden])');
        expect(badge()?.textContent).toBe('1');

        requireButton(picker, 'button[aria-label^="MEAL_DETAIL.REMOVE_FAVORITE"]').click();
        harness.detectChanges();
        expect(picker.querySelector('[role="status"]')?.textContent).toContain('MEAL_FAVORITES.REMOVED');
        expect(badge()).toBeNull();
        requireButton(picker, '.undo button').click();
        harness.detectChanges();

        expect(picker.querySelector('[role="alert"]')?.textContent).toContain('MEAL_FAVORITES.RESTORE_ERROR');
        expect(badge()).toBeNull();
        expect(picker.querySelector('[role="status"]')?.textContent).toContain(favorite.name);
        expect(requireButton(picker, '.undo button').disabled).toBe(false);
        expect(harness.routeNativeElement?.querySelector('fd-meal-card button[aria-label^="MEAL_DETAIL.ADD_FAVORITE"]')).toBeInstanceOf(
            HTMLButtonElement,
        );

        requireButton(picker, '.undo button').click();
        harness.detectChanges();
        expect(picker.querySelector('.undo')).toBeNull();
        expect(badge()?.textContent).toBe('1');
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(picker.querySelector('.meal .copy strong')?.textContent).toBe(favorite.name);
        });
        expect(favoriteService.remove).toHaveBeenCalledExactlyOnceWith(favorite.id);
        expect(favoriteService.restore.mock.calls).toEqual([[favorite.id], [favorite.id]]);
        expect(harness.routeNativeElement?.querySelector('fd-meal-card button[aria-label^="MEAL_DETAIL.REMOVE_FAVORITE"]')).toBeInstanceOf(
            HTMLButtonElement,
        );
    });

    it('dismisses the open picker and cancels its pending undo when leaving the diary', async () => {
        const diary = await renderMealDiaryAsync();
        const { harness, meal, favoriteService } = diary;
        const favorite = createFavorite({ mealId: meal.id, name: 'Saved lunch' });
        const pendingUndo = new Subject<FavoriteMeal>();
        favoriteService.remove.mockReturnValueOnce(of(undefined));
        favoriteService.restore.mockReturnValueOnce(pendingUndo);
        const picker = await openRenderedFavoritesPickerAsync(diary, favorite);

        requireButton(picker, 'button[aria-label^="MEAL_DETAIL.REMOVE_FAVORITE"]').click();
        harness.detectChanges();
        requireButton(picker, '.undo button').click();
        harness.detectChanges();
        expect(pendingUndo.observed).toBe(true);

        await harness.navigateByUrl('/statistics', DiaryDestinationTestPage);
        expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toBe('Statistics');
        expect(picker.isConnected).toBe(false);
        expect(pendingUndo.observed).toBe(false);
    });
});

async function openRenderedFavoritesPickerAsync(
    { harness, favoriteService }: RenderedMealDiary,
    favorite: FavoriteMeal,
): Promise<HTMLElement> {
    favoriteService.getPage.mockReturnValue(of({ data: [favorite], page: 1, limit: PAGE_LIMIT, totalItems: 1, totalPages: 1 }));
    for (const block of await harness.fixture.getDeferBlocks()) {
        await block.render(DeferBlockState.Complete);
    }
    harness.detectChanges();
    const route = harness.routeNativeElement;
    if (route === null) {
        throw new Error('Meal diary was not rendered');
    }
    requireButton(route, '[data-tour-id="meal-list-favorites"] button').click();
    await vi.dynamicImportSettled();
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
    const picker = document.querySelector<HTMLElement>('fd-favorite-foods-dialog');
    if (picker === null) {
        throw new Error('Expected meal favorites picker');
    }
    return picker;
}

type RenderedMealDiary = {
    harness: RouterTestingHarness;
    meal: Meal;
    mealService: {
        queryOverview: ReturnType<typeof vi.fn<MealService['queryOverview']>>;
        getById: ReturnType<typeof vi.fn<MealService['getById']>>;
        repeatSelection: ReturnType<typeof vi.fn<MealService['repeatSelection']>>;
        undoRepeatedDay: ReturnType<typeof vi.fn<MealService['undoRepeatedDay']>>;
        deleteById: ReturnType<typeof vi.fn<MealService['deleteById']>>;
    };
    favoriteService: {
        add: ReturnType<typeof vi.fn<FavoriteMealService['add']>>;
        getLookupPage: ReturnType<typeof vi.fn<FavoriteMealService['getLookupPage']>>;
        getPage: ReturnType<typeof vi.fn<FavoriteMealService['getPage']>>;
        remove: ReturnType<typeof vi.fn<FavoriteMealService['remove']>>;
        restore: ReturnType<typeof vi.fn<FavoriteMealService['restore']>>;
    };
};

async function renderMealDiaryAsync(
    overrides: Partial<Meal> = {},
    initialFavorites: FavoriteMeal[] = [],
    url = '/meals',
): Promise<RenderedMealDiary> {
    const meal = createMockMeal({
        id: entityId<'meal'>('diary-meal'),
        revision: 'saved-revision',
        isNutritionAutoCalculated: false,
        ...overrides,
    });
    const mealService = {
        queryOverview: vi
            .fn<MealService['queryOverview']>()
            .mockReturnValue(
                of({ ...createOverview([meal]), favoriteItems: initialFavorites, favoriteTotalCount: initialFavorites.length }),
            ),
        getById: vi.fn<MealService['getById']>().mockReturnValue(of(meal)),
        repeatSelection: vi.fn<MealService['repeatSelection']>().mockReturnValue(of({ count: 1, undoToken: 'undo', undoDeadlineMs: 0 })),
        undoRepeatedDay: vi.fn<MealService['undoRepeatedDay']>().mockReturnValue(of(1)),
        deleteById: vi.fn<MealService['deleteById']>().mockReturnValue(of(undefined)),
    };
    const favoriteService = {
        isFavorite: vi.fn<FavoriteMealService['isFavorite']>().mockReturnValue(of(meal.isFavorite ?? false)),
        add: vi.fn<FavoriteMealService['add']>(),
        getLookupPage: vi.fn<FavoriteMealService['getLookupPage']>(),
        getPage: vi.fn<FavoriteMealService['getPage']>(),
        remove: vi.fn<FavoriteMealService['remove']>(),
        restore: vi.fn<FavoriteMealService['restore']>(),
    };
    vi.stubGlobal('matchMedia', (media: string) => ({ matches: false, media }));
    TestBed.configureTestingModule({
        deferBlockBehavior: DeferBlockBehavior.Manual,
        providers: [
            provideTranslateTesting(),
            // Keep native history.back() from delivering the previous dialog's popstate to this fixture.
            { provide: FD_UI_DIALOG_HISTORY, useValue: { connect: vi.fn(), track: vi.fn() } },
            provideRouter(
                [
                    { path: 'meals', component: MealListComponent },
                    { path: 'meals/add', component: DiaryDestinationTestPage },
                    { path: 'meals/:id/edit', component: DiaryDestinationTestPage },
                    { path: 'statistics', component: DiaryDestinationTestPage },
                ],
                withComponentInputBinding(),
            ),
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: AuthService, useValue: { isAuthenticated: signal(true), isPremium: signal(false), getUserId: (): null => null } },
            { provide: MealService, useValue: mealService },
            { provide: FavoriteMealService, useValue: favoriteService },
            { provide: FAVORITE_PRODUCTS, useValue: { page: vi.fn(() => of({ data: [] })) } },
            { provide: FAVORITE_RECIPES, useValue: { page: vi.fn(() => of({ data: [] })) } },
            { provide: PRODUCT_LOOKUP, useValue: vi.fn() },
            { provide: RECIPE_LOOKUP, useValue: {} },
            { provide: DAILY_NUTRITION, useValue: vi.fn() },
            {
                provide: QuickMealService,
                useValue: {
                    captureDraftSession: vi.fn(() => signal(true)),
                    createDefaultDetails: vi.fn(() => ({ date: '2026-12-22', time: '09:00', suggestedMealType: 'BREAKFAST' })),
                    items: signal([]),
                    hasItems: signal(false),
                    isSaving: signal(false),
                },
            },
            { provide: BreakpointObserver, useValue: mockBreakpointObserver },
        ],
    });
    const harness = await RouterTestingHarness.create(url);
    return { harness, meal, mealService, favoriteService };
}

async function openRenderedMealDetailsAsync(overrides: Partial<Meal> = {}, url?: string): Promise<RenderedMealDiary> {
    const diary = await renderMealDiaryAsync(overrides, [], url);
    const { harness } = diary;
    const route = harness.routeNativeElement;
    if (route === null) {
        throw new Error('Meal diary was not rendered');
    }
    const opened = firstValueFrom(TestBed.inject(Dialog).afterOpened);
    requireButton(route, 'fd-meal-card .diary-open').click();
    const dialog = await opened;
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(dialog.overlayRef.overlayElement.querySelector('fd-meal-detail button[aria-label="COMMON.CLOSE"]')).toBeInstanceOf(
            HTMLButtonElement,
        );
    });
    return diary;
}

function emptyRepeatPreview(date: string | undefined): Observable<MealOverview> {
    return of({ ...createOverview([]), daySummaries: [{ date: date ?? '', mealCount: 0, totalCalories: 0 }] });
}

async function waitForRepeatAsync(harness: RouterTestingHarness): Promise<void> {
    await vi.waitFor(() => {
        harness.detectChanges();
        const save = [...document.querySelectorAll<HTMLButtonElement>('fd-meal-repeat-dialog button')].find(
            button => button.querySelector('.fd-ui-button__label')?.textContent.trim() === 'MEAL_REPEAT.SAVE',
        );
        expect(save?.disabled).toBe(false);
    });
}

function clickDetailAction(selector: string, label: string): void {
    const control = [...document.querySelectorAll<HTMLButtonElement>(`${selector} button`)].find(
        button => button.getAttribute('aria-label') === label || button.querySelector('.fd-ui-button__label')?.textContent.trim() === label,
    );
    if (control === undefined) {
        throw new Error(`Details action ${label} was not rendered`);
    }
    control.click();
}

function requireButton(root: Document | HTMLElement, selector: string): HTMLButtonElement {
    const control = root.querySelector<HTMLButtonElement>(selector);
    if (control === null) {
        throw new Error(`Details control ${selector} was not rendered`);
    }
    return control;
}

function registerFilterInteractionTests(context: TestContext): void {
    it('applies changed filters, resets to page one, and removes individual chips', () => {
        const component = context.component();
        const filters = {
            dateRange: { start: new Date('2026-01-01T00:00:00'), end: new Date('2026-01-02T00:00:00') },
            mealTypes: ['Dinner'],
            caloriesFrom: 0,
            caloriesTo: 500,
            hasImage: false,
            hasAiSession: true,
        };
        context.mockFdDialogService.open.mockReturnValue({ afterClosed: () => of(filters) });
        component['openFilters']();
        TestBed.tick();
        expect(component['searchModel']()).toMatchObject(filters);
        expect(component['activeFilterChips']().length).toBeGreaterThan(0);
        expect(component['hasActiveFilters']()).toBe(true);
        expect(context.mockMealService.queryOverview).toHaveBeenLastCalledWith(
            1,
            expect.any(Number),
            expect.objectContaining({ caloriesFrom: 0, hasImage: false }),
            expect.anything(),
        );
        component['removeFilter']('hasImage');
        component['resetFilters']();
        expect(component['hasActiveFilters']()).toBe(false);
    });
    it.each([null, undefined])('does not reload after cancelling filters: %s', result => {
        context.mockFdDialogService.open.mockReturnValue({ afterClosed: () => of(result) });
        const previousCalls = context.mockMealService.queryOverview.mock.calls.length;
        context.component()['openFilters']();
        expect(context.mockMealService.queryOverview).toHaveBeenCalledTimes(previousCalls);
    });
    it('ignores equivalent filters including reordered meal types', () => {
        const component = context.component();
        component['searchModel'].update(value => ({ ...value, mealTypes: ['Dinner', 'Snack'] }));
        const filters = { ...component['searchModel'](), mealTypes: ['Snack', 'Dinner'] };
        context.mockFdDialogService.open.mockReturnValue({ afterClosed: () => of(filters) });
        const previousCalls = context.mockMealService.queryOverview.mock.calls.length;
        component['openFilters']();
        expect(context.mockMealService.queryOverview).toHaveBeenCalledTimes(previousCalls);
    });
    it('retries both the unfiltered overview and filtered results', () => {
        context.component()['retryLoad']();
        TestBed.tick();
        expect(context.mockMealService.queryOverview).toHaveBeenLastCalledWith(
            1,
            expect.any(Number),
            expect.anything(),
            expect.objectContaining({ include: true }),
        );
        context.component()['searchModel'].update(value => ({ ...value, hasImage: true }));
        context.component()['retryLoad']();
        TestBed.tick();
        expect(context.mockMealService.queryOverview).toHaveBeenLastCalledWith(
            1,
            expect.any(Number),
            expect.objectContaining({ hasImage: true }),
            expect.objectContaining({ include: true }),
        );
    });
}

function registerFavoritesPickerWiringTests(context: TestContext): void {
    it('should add meal favorite and refresh favorites', () => {
        const meal = createMockMeal({ id: entityId<'meal'>('meal-1'), isFavorite: false, favoriteMealId: null });
        context.component()['mealData'].setData(createPageOf([meal]));

        context.component()['onMealFavoriteToggle'](meal);

        expect(context.mockFavoriteMealService.add).toHaveBeenCalledWith('meal-1');
        expect(context.component()['mealData'].items()[0]).toMatchObject({ isFavorite: true, favoriteMealId: 'favorite-1' });
        expect(context.mockFavoriteMealService.getPage).toHaveBeenCalled();
    });

    it('wires remove, restore and repeat to the current diary filters', async () => {
        const fixture = context.fixture();
        const favorite = createFavorite();
        const closed = new Subject<boolean>();
        mockDialogRef.afterClosed.mockReturnValueOnce(closed);
        const button = await renderFavoritesButtonAsync(fixture);
        const scroll = vi.fn();
        const container = button.closest<HTMLElement>('[fdpagecontainer]');
        if (container === null) {
            throw new Error('Expected the diary container');
        }
        container.scrollIntoView = scroll;

        button.click();
        await vi.dynamicImportSettled();
        const options = context.mockFdDialogService.open.mock.calls.at(-1)?.[1] as {
            data: {
                removeMeal: (item: FavoriteMeal) => Observable<boolean>;
                restoreMeal: (item: FavoriteMeal) => Observable<boolean>;
                repeat: (item: FavoriteMeal, refresh: () => void) => Observable<boolean>;
            };
        };
        options.data.removeMeal(favorite).subscribe();
        options.data.restoreMeal(favorite).subscribe();
        mockDialogRef.afterClosed.mockReturnValueOnce(of({ action: 'Repeat', id: favorite.mealId, repeatedAt: favorite.mealDate }));
        await expect(firstValueFrom(options.data.repeat(favorite, vi.fn()))).resolves.toBe(true);
        expect(context.mockFavoriteMealService.remove).toHaveBeenCalledWith('favorite-1');
        expect(context.mockFavoriteMealService.restore).toHaveBeenCalledWith('favorite-1');
        expect(context.mockMealService.getById).toHaveBeenCalledExactlyOnceWith('meal-1');
        expect(context.mockFdDialogService.open).toHaveBeenLastCalledWith(
            expect.any(Function),
            expect.objectContaining({
                preset: 'detail',
                data: expect.objectContaining({ repeatType: undefined, startInRepeat: true, revision: 'saved-revision' }) as unknown,
            }),
        );
        expect(scroll).not.toHaveBeenCalled();

        closed.next(true);
        closed.complete();

        expect(scroll).toHaveBeenCalledOnce();
    });

    it('does not open the favorites picker after leaving the diary during its lazy load', async () => {
        const fixture = context.fixture();
        const button = await renderFavoritesButtonAsync(fixture);

        button.click();
        fixture.destroy();
        await vi.dynamicImportSettled();

        expect(context.mockFdDialogService.open).not.toHaveBeenCalled();
    });
    it('refreshes the current page after creating a meal', () => {
        const component = context.component();
        context.fixture().detectChanges();
        component['container']().nativeElement.scrollIntoView = vi.fn();
        component['onMealCreated']();
        TestBed.tick();
        expect(context.mockMealService.queryOverview).toHaveBeenLastCalledWith(
            1,
            expect.any(Number),
            expect.anything(),
            expect.objectContaining({ include: false }),
        );
    });
}

async function renderFavoritesButtonAsync(fixture: ComponentFixture<MealListComponent>): Promise<HTMLButtonElement> {
    fixture.detectChanges();
    const actions = requiredItem(await fixture.getDeferBlocks(), 0);
    await actions.render(DeferBlockState.Complete);
    const host = fixture.nativeElement as HTMLElement;
    const button = host.querySelector<HTMLButtonElement>('[data-tour-id="meal-list-favorites"] button');
    if (button === null) {
        throw new Error('Expected the rendered favorites action');
    }
    return button;
}
function registerDiaryRangeTests(context: TestContext): void {
    it('retains the applied range after cancel and allows choosing custom dates repeatedly', () => {
        const fixture = context.fixture();
        fixture.detectChanges();
        context.component()['switchView']('history');
        fixture.detectChanges();
        const picker = fixture.debugElement.query(By.css('fd-diary-search fd-ui-select')).injector.get(FdUiSelectComponent<number>);
        const custom = { value: -1, label: 'MEAL_LIST.RANGE' };
        const previous = picker.value();
        mockDialogRef.afterClosed.mockReturnValueOnce(of(null));
        picker['onOptionSelect'](custom);
        fixture.detectChanges();
        expect(picker.value()).toBe(previous);
        mockDialogRef.afterClosed.mockReturnValueOnce(
            of({
                ...context.component()['searchModel'](),
                dateRange: { start: new Date('2026-01-01'), end: new Date('2026-01-02') },
            }),
        );
        picker['onOptionSelect'](custom);
        fixture.detectChanges();
        expect(picker.value()).toBeNull();
        picker['onOptionSelect'](custom);
        const openings = 3;
        expect(context.mockFdDialogService.open).toHaveBeenCalledTimes(openings);
    });
}

function registerAiSaveNavigationTests(context: TestContext): void {
    it.each(['history', 'another day', 'same view'])('finishes an AI meal save in %s without overriding newer navigation', view => {
        profile.set({ timeZoneId: 'UTC' });
        context.fixture().detectChanges();
        const component = context.component();
        component['selectDay'](new Date('2026-05-07T00:00:00'));
        TestBed.tick();
        const pending = new Subject<Meal>();
        context.mockMealService.create.mockReturnValueOnce(pending);
        component['onAiMealCreateRequested']({
            source: 'Text',
            recognizedAtUtc: '2026-05-07T10:00:00Z',
            date: '2026-05-06',
            time: '11:00',
            items: [],
        });
        expect(component['isAiMealSaving']()).toBe(true);
        if (view === 'history') {
            component['switchView']('history');
            component['changeType']('LUNCH');
        } else if (view === 'another day') {
            component['selectDay'](new Date('2026-05-05T00:00:00'));
        }
        TestBed.tick();
        context.mockMealService.queryOverview.mockClear();
        pending.next(createMockMeal({ date: utcInstant('2026-05-06T11:00:00Z') }));
        pending.complete();
        TestBed.tick();
        expect(component['isAiMealSaving']()).toBe(false);
        expect(context.mockMealService.queryOverview).toHaveBeenCalled();
        if (view === 'history') {
            expect(component['isHistory']()).toBe(true);
            expect(component['searchModel']().mealTypes).toEqual(['LUNCH']);
        } else {
            expect(component['selectedDate']()).toBe(view === 'same view' ? '2026-05-06' : '2026-05-05');
        }
    });
}

function registerDiaryTests(context: TestContext): void {
    it('requests the selected calendar date with its Monday and seeds all entry points with that date', async () => {
        context.fixture().detectChanges();
        const day = new Date('2026-12-30T00:00:00');
        context.component()['selectDay'](day);
        TestBed.tick();
        expect(context.mockMealService.queryOverview).toHaveBeenLastCalledWith(
            1,
            PAGE_LIMIT,
            expect.objectContaining({
                diaryDate: '2026-12-30',
                stripStart: '2026-12-28',
                groupByDay: true,
            }),
            expect.anything(),
        );
        expect(context.component()['captureMealClock']().original.getDate()).toBe(day.getDate());
        await context.component()['goToMealAddAsync']('BREAKFAST');
        expect(context.mockNavigationService.navigateToMealAddAsync).toHaveBeenLastCalledWith(
            'BREAKFAST',
            expect.objectContaining({ day }),
        );
    });

    it('captures the current profile time for each recognition without changing the selected date', () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            profile.set({ timeZoneId: 'Asia/Kathmandu' });
            vi.setSystemTime(new Date('2026-12-30T02:25:00Z'));
            context.fixture().detectChanges();
            const component = context.component();
            component['selectDay'](new Date('2026-12-22T00:00:00'));
            const capture = component['captureMealClock'];
            expect(capture().original.toISOString()).toBe('2026-12-22T02:25:00.000Z');
            vi.setSystemTime(new Date('2026-12-30T07:15:00Z'));
            const zone = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Kathmandu' }).resolvedOptions().timeZone;
            expect(capture()).toEqual({ zone, original: new Date('2026-12-22T07:15:00Z') });
        } finally {
            vi.useRealTimers();
        }
    });

    it('retries the failed third page of history instead of the last successful page', () => {
        const page = 3;
        const component = context.component();
        context.fixture().detectChanges();
        setPageContainerScrollMock(context.fixture());
        component['switchView']('history');
        TestBed.tick();
        context.mockMealService.queryOverview.mockReturnValue(throwError(() => new Error('network')));
        component['onPageChange'](page - 1);
        TestBed.tick();
        component['retryLoad']();
        TestBed.tick();
        expect(context.mockMealService.queryOverview).toHaveBeenLastCalledWith(
            page,
            PAGE_LIMIT,
            expect.objectContaining({ groupByDay: true }),
            expect.anything(),
        );
    });
    it('suppresses remaining calories only when the energy estimate is incomplete', () => {
        const component = context.component();
        const day = { date: component['selectedDate'](), calorieGoal: 2000, totalCalories: 500, mealCount: 1 };
        context.mockMealService.queryOverview.mockReturnValueOnce(
            of({ ...createOverview([]), daySummaries: [{ ...day, unknownNutrients: ['caloriesPerBase'] }] }),
        );
        context.fixture().detectChanges();
        expect(component['remainingCalories']()).toBeNull();
        context.mockMealService.queryOverview.mockReturnValueOnce(
            of({ ...createOverview([]), daySummaries: [{ ...day, unknownNutrients: ['fiberPerBase'] }] }),
        );
        component['reloadCurrentPage']();
        TestBed.tick();
        expect(component['remainingCalories']()).toBe(day.calorieGoal - day.totalCalories);
    });
}

function registerHistoryTests(context: TestContext): void {
    it('applies presets, resets the type and opens the advanced dialog for multiple types', () => {
        const fixture = context.fixture();
        const component = context.component();
        fixture.detectChanges();
        component['switchView']('history');
        fixture.detectChanges();
        const selectors = fixture.debugElement.queryAll(By.css('fd-diary-search fd-ui-select'));
        const period = requiredItem(selectors, 0);
        const type = requiredItem(selectors, 1);
        const customDays = 4;
        period.triggerEventHandler('optionSelected', { value: customDays });
        fixture.detectChanges();
        expect(period.injector.get(FdUiSelectComponent).value()).toBeNull();
        expect(component['searchModel']().dateRange?.end).toEqual(component['today']());
        period.triggerEventHandler('optionSelected', { value: 0 });
        expect(component['searchModel']().dateRange).toBeNull();
        type.triggerEventHandler('optionSelected', { value: 'BREAKFAST' });
        expect(component['searchModel']().mealTypes).toEqual(['BREAKFAST']);
        mockDialogRef.afterClosed.mockReturnValueOnce(of(null));
        type.triggerEventHandler('optionSelected', { value: 'many' });
        expect(mockFdDialogService.open).toHaveBeenCalledOnce();
        type.triggerEventHandler('optionSelected', { value: 'all' });
        expect(component['searchModel']().mealTypes).toEqual([]);
    });

    it('debounces text, skips repeats and ignores a pending search on return to the day view', () => {
        const fixture = context.fixture();
        const component = context.component();
        fixture.detectChanges();
        component['switchView']('history');
        fixture.detectChanges();
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
        const input = fixture.debugElement.query(By.css('fd-diary-search fd-ui-input'));
        const delay = 250;
        input.triggerEventHandler('valueChange', 'ri');
        input.triggerEventHandler('valueChange', 'rice');
        expect(component['searchModel']().search).not.toBe('rice');
        vi.advanceTimersByTime(delay);
        expect(component['searchModel']().search).toBe('rice');
        const applied = component['searchModel']();
        input.triggerEventHandler('valueChange', 'rice');
        vi.advanceTimersByTime(delay);
        expect(component['searchModel']()).toBe(applied);
        input.triggerEventHandler('valueChange', null);
        vi.advanceTimersByTime(delay);
        expect(component['searchModel']().search).toBe('');
        input.triggerEventHandler('valueChange', 'ignored');
        component['switchView']('day');
        vi.advanceTimersByTime(delay);
        expect(component['isHistory']()).toBe(false);
        component['switchView']('history');
        expect(component['searchModel']().search).toBe('');
    });
}
function registerCalendarTests(context: TestContext): void {
    it('carries the selected weekday across years and renders both years on a history period', () => {
        const fixture = context.fixture();
        fixture.detectChanges();
        context.component()['selectDay'](new Date('2021-01-05T00:00:00'));
        fixture.detectChanges();
        fixture.debugElement.query(By.css('fd-diary-week [icon="chevron_left"]')).triggerEventHandler('click');
        fixture.detectChanges();
        expect(context.component()['selectedDate']()).toBe('2020-12-29');
        const history = TestBed.createComponent(MealListHistoryComponent);
        history.componentRef.setInput('dateRange', { start: new Date('2020-12-29T00:00:00'), end: new Date('2021-01-05T00:00:00') });
        expect(history.componentInstance['period']()).toMatch(/2020.*2021/);
        history.destroy();
    });

    it('shows lower bounds, sorts newest first and distinguishes absent goals from missing totals', () => {
        const first = createMockMeal({ date: utcInstant(new Date('2024-03-15T09:00:00').toISOString()) });
        const second = createMockMeal({ id: entityId<'meal'>('2'), date: utcInstant(new Date('2024-03-15T15:00:00').toISOString()) });
        const summary = { date: '2024-03-15', totalCalories: 500, mealCount: 2, unknownNutrients: ['caloriesPerBase'] };
        mockMealService.queryOverview.mockReturnValue(of({ ...createOverview([first, second]), daySummaries: [summary] }));
        const component = context.component();
        component['reloadCurrentPage']();
        TestBed.tick();
        component['descending'].set(true);
        expect(component['entries']()).toEqual([second, first]);
        expect(requiredItem(component['groupedMeals'](), 0).totalCalories).toContain('≥500');
        const macros = TestBed.createComponent(MealDayMacrosComponent);
        macros.componentRef.setInput('summary', { ...summary, totalProteins: null, proteinGoal: 50, totalFats: 10, fatGoal: null });
        expect(macros.componentInstance['nutrients']().map(item => item.percent)).toEqual([0, null]);
    });
}

function registerDiaryReturnTests(context: TestContext): void {
    it('keeps the history query and its own scroll when opening the editor via a day', async () => {
        context.fixture().destroy();
        const query = { view: 'history', search: 'rice' };
        const top = 325;
        const location = TestBed.inject(Location);
        vi.spyOn(location, 'getState').mockReturnValue({ diaryQuery: query, diaryScroll: top, retained: true });
        const replace = vi.spyOn(location, 'replaceState');
        TestBed.inject(ActivatedRoute).snapshot.queryParams = query;
        const fixture = TestBed.createComponent(MealListComponent);
        fixture.componentRef.setInput('view', 'history');
        fixture.componentRef.setInput('search', 'rice');
        const viewport = fixture.nativeElement as HTMLElement;
        viewport.classList.add('fd-root__viewport');
        const scrollTo = vi.fn();
        viewport.scrollTo = scrollTo;
        fixture.detectChanges();
        TestBed.tick();
        expect(scrollTo).toHaveBeenCalledWith({ top, behavior: 'instant' });
        Object.defineProperty(viewport, 'scrollTop', { value: top, writable: true });
        fixture.componentInstance['switchView']('day');
        viewport.scrollTop = 0;
        expect(fixture.componentInstance['selectedDay']()).toEqual(fixture.componentInstance['today']());
        await fixture.componentInstance['goToMealAddAsync']();
        expect(replace).toHaveBeenCalledWith(
            expect.any(String),
            '',
            expect.objectContaining({
                retained: true,
                diaryQuery: expect.objectContaining(query) as unknown,
                diaryScroll: top,
                diaryReturnToDay: true,
            }),
        );
    });

    it('returns to the editor origin from a saved day and accepts an empty browser state', async () => {
        const location = TestBed.inject(Location);
        const state = vi.spyOn(location, 'getState').mockReturnValue({ diaryQuery: { view: 'history', search: 'rice' } });
        const fixture = TestBed.createComponent(MealListComponent);
        fixture.detectChanges();
        fixture.componentInstance['switchView']('history');
        expect(fixture.componentInstance['searchModel']().search).toBe('rice');
        state.mockReturnValue(null);
        const replace = vi.spyOn(location, 'replaceState');
        await fixture.componentInstance['goToMealAddAsync']();
        expect(replace).toHaveBeenCalledWith(
            expect.any(String),
            '',
            expect.objectContaining({ diaryQuery: expect.objectContaining({ search: 'rice' }) as unknown }),
        );
    });
}

function registerRepeatOriginTests(context: TestContext): void {
    it('offers a prior recorded date for an empty current day', () => {
        const component = context.component();
        const today = component['selectedDate']();
        const earlier = '2020-01-01';
        mockMealService.queryOverview.mockReturnValue(
            of({ ...createOverview([]), daySummaries: [{ date: today, mealCount: 0, totalCalories: 0 }], datesWithMeals: [earlier] }),
        );
        context.fixture().detectChanges();
        expect(component['repeatSuggestion']()?.sourceDate).toBe(earlier);
    });
    it('does not mistake a filtered history group for the full source day', async () => {
        const fixture = context.fixture();
        const component = context.component();
        profile.set({ timeZoneId: 'UTC' });
        fixture.componentRef.setInput('view', 'history');
        mockMealService.queryOverview.mockReturnValue(
            of({ ...createOverview([createMockMeal()]), daySummaries: [{ date: '2024-03-15', mealCount: 3, totalCalories: 1500 }] }),
        );
        fixture.detectChanges();
        await component['openRepeatDayAsync'](new Date('2024-03-15T00:00:00'));
        expect(mockFdDialogService.open).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ data: expect.objectContaining({ filteredSource: true, sourceDate: '2024-03-15' }) as unknown }),
        );
    });
    it('clears stale browser history before the editor opens from the current day', () => {
        const fixture = context.fixture();
        fixture.detectChanges();
        const location = TestBed.inject(Location);
        vi.spyOn(location, 'getState').mockReturnValue({ diaryQuery: { view: 'history', search: 'past' } });
        const replace = vi.spyOn(location, 'replaceState');
        context.component()['rememberEditorOrigin']();
        expect(replace).toHaveBeenCalledWith(
            expect.any(String),
            '',
            expect.objectContaining({ diaryQuery: undefined, diaryReturnToDay: true }),
        );
    });
}

function registerRepeatTests(context: TestContext): void {
    it('defaults to yesterday, clears a matching target and selects the completed day', async () => {
        const component = context.component();
        context.fixture().detectChanges();
        setPageContainerScrollMock(context.fixture());
        const day = new Date('2024-03-15T00:00:00');
        component['selectDay'](day);
        await component['openRepeatDayAsync'](undefined);
        expect(mockFdDialogService.open).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({
                data: expect.objectContaining({ sourceDate: '2024-03-14', targetDate: '2024-03-15' }) as unknown,
            }),
        );
        expect(component['selectedDay']()).toEqual(day);
        component['switchView']('history');
        mockDialogRef.afterClosed.mockReturnValueOnce(of({ targetDate: '2024-03-16' }));
        await component['openRepeatDayAsync'](day);
        expect(mockFdDialogService.open).toHaveBeenLastCalledWith(
            expect.anything(),
            expect.objectContaining({
                data: expect.objectContaining({ sourceDate: '2024-03-15', targetDate: '' }) as unknown,
            }),
        );
        expect(component['isHistory']()).toBe(false);
        expect(component['selectedDate']()).toBe('2024-03-16');
    });

    it('refreshes the zone, seeds the editor and selects the profile date of the saved repeat', async () => {
        const component = context.component();
        context.fixture().detectChanges();
        setPageContainerScrollMock(context.fixture());
        const timeZoneId = 'Pacific/Kiritimati';
        profile.set({ timeZoneId });
        TestBed.tick();
        expect(mockMealService.queryOverview).toHaveBeenLastCalledWith(
            1,
            PAGE_LIMIT,
            expect.objectContaining({ timeZoneId }),
            expect.anything(),
        );
        await component['goToMealAddAsync']();
        expect(mockNavigationService.navigateToMealAddAsync).toHaveBeenCalledWith(
            undefined,
            expect.objectContaining({ instant: expect.any(Date) as unknown }),
        );
        await component['openRepeatDayAsync'](undefined);
        expect(mockFdDialogService.open).toHaveBeenLastCalledWith(
            expect.anything(),
            expect.objectContaining({ data: expect.objectContaining({ timeZoneId }) as unknown }),
        );
        const meal = createMockMeal();
        await component['repeatAsync'](meal);
        expect(mockMealService.repeatSelection).not.toHaveBeenCalled();
        mockDialogRef.afterClosed.mockReturnValueOnce(
            of({ action: 'Repeat', id: meal.id, repeatedAt: utcInstant('2024-03-15T18:00:00Z') }),
        );
        await component['repeatAsync'](meal);
        expect(component['selectedDate']()).toBe('2024-03-16');
        expect(context.fixture().debugElement.injector.get(MealListFacade).repeatedAt()).toBeNull();
    });
}
function registerRepeatTeardownTests(context: TestContext): void {
    it('abandons both repeat actions if the page closes while loading the dialogs', async () => {
        const day = context.component()['openRepeatDayAsync'](undefined);
        const meal = context.component()['repeatAsync'](createMockMeal());
        context.fixture().destroy();
        await Promise.all([day, meal]);
        expect(mockFdDialogService.open).not.toHaveBeenCalled();
    });

    it('closes pending repeat dialogs when leaving the diary without writing a meal', async () => {
        const close = vi.fn();
        const afterClosed = (): Subject<void> => new Subject<void>();
        mockFdDialogService.open.mockReturnValue({ close, afterClosed });
        await context.component()['openRepeatDayAsync'](undefined);
        const pending = context.component()['repeatAsync'](createMockMeal());
        const both = 2;
        await vi.waitFor(() => {
            expect(mockFdDialogService.open).toHaveBeenCalledTimes(both);
        });
        context.fixture().destroy();
        await pending;
        expect(close).toHaveBeenCalledTimes(both);
        expect(mockMealService.repeatSelection).not.toHaveBeenCalled();
    });
}

describe('Initial diary query', () => {
    it('keeps the current URL visible without duplicate emissions before route inputs bind', () => {
        TestBed.configureTestingModule({ providers: [provideRouter([]), MealListRouteStateFacade] });
        const route = TestBed.inject(MealListRouteStateFacade);
        const changed = vi.fn();
        const sub = route.changes.subscribe(changed);
        TestBed.tick();
        expect(changed).toHaveBeenCalledExactlyOnceWith(route.initial);
        route.bind(signal({ ...route.initial, page: 2 }));
        TestBed.tick();
        expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }));
        sub.unsubscribe();
    });
});
