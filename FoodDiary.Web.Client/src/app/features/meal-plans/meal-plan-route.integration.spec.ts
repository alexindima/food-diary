import { HttpErrorResponse, HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FdTourService } from 'fd-tour';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../testing/translate-testing.module';
import type { PageOf } from '../../shared/models/page-of.data';
import { type Recipe, RecipeVisibility } from '../../shared/models/recipe.data';
import { utcInstant } from '../../shared/models/semantics/date-value';
import { entityId } from '../../shared/models/semantics/entity-id';
import type { ShoppingList } from '../../shared/models/shopping-list.data';
import { NUTRITION_GOAL_LOOKUP } from '../goals/contracts/nutrition-goal-lookup';
import { QuickMealService } from '../meals/contracts/quick-meal';
import { PRODUCT_LOOKUP, type ProductLookup } from '../products/contracts/product-lookup';
import { RECIPE_LOOKUP, type RecipeLookup } from '../recipes/contracts/recipe-lookup';
import { MealPlanService } from './api/meal-plan.service';
import { MealPlanDiaryFacade } from './lib/meal-plan-diary.facade';
import mealPlanRoutes from './meal-plan.routes';
import type { MealPlan, MealPlanSummary } from './models/meal-plan.data';
import {
    planDayNumberFromStored,
    planDurationDaysFromStored,
    plannedMealTypeFromStored,
    plannedServingsFromStored,
} from './models/meal-plan-values';

const CATALOGUE_URL = '/meal-plans';
const CURATED_PLAN_URL = '/meal-plans/curated';
const PERSONAL_PLAN_URL = '/meal-plans/personal';
const INVALID_PLAN_URL = '/meal-plans/%20';
const SAVED_PLANS_URL = '/meal-plans?source=saved';
const SHOPPING_URL = '/shopping-lists';
const BACK = 'MEAL_PLANS.BACK';
const ADOPT = 'MEAL_PLANS.ADOPT';
const DELETE_ACTION = 'MEAL_PLANS.DELETE_PLAN';
const SHOPPING_ACTION = 'MEAL_PLANS.GENERATE_SHOPPING_LIST';
const DELETE_CONFIRMATION = 'fd-confirm-delete-dialog';
const TITLE = '.meal-plan-detail__title';
const CARD = '.meal-plan-card';
const SECOND_PAGE = 2;
const PAGE_SIZE = 50;
const PLAN_DAYS = 7;
const PLANNED_SERVINGS = 2;
const ADD_TO_DIARY = 'MEAL_PLANS.ADD_TO_DIARY';

const CURATED_PLAN: MealPlan = {
    id: entityId<'meal-plan'>('curated'),
    name: 'Curated Mediterranean week',
    dietType: 'Mediterranean',
    durationDays: planDurationDaysFromStored(PLAN_DAYS),
    isCurated: true,
    days: [],
};
const PERSONAL_PLAN: MealPlan = {
    ...CURATED_PLAN,
    id: entityId<'meal-plan'>('personal'),
    name: 'My Mediterranean week',
    isCurated: false,
};

const GENERATED_LIST: ShoppingList = {
    id: entityId<'shopping-list'>('from-meal-plan'),
    name: 'Mediterranean groceries',
    createdAt: utcInstant('2026-11-20T12:00:00Z'),
    revision: 'generated',
    items: [],
};

@Component({ template: '<h1>Shopping lists opened</h1>', changeDetection: ChangeDetectionStrategy.OnPush })
class MealPlanShoppingDestinationComponent {}

type MealPlansApi = {
    [Method in 'getActive' | 'getPage' | 'getById' | 'adopt' | 'deletePlan' | 'previewShoppingList' | 'generateShoppingList']: Mock<
        MealPlanService[Method]
    >;
};

afterEach(() => {
    TestBed.inject(FdUiDialogService).closeAll();
    TestBed.inject(HttpTestingController).verify();
    vi.unstubAllGlobals();
});

function setupMealPlans(getRecipe = vi.fn<RecipeLookup['getById']>()): MealPlansApi {
    vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({ matches: false })),
    );
    const api: MealPlansApi = {
        getActive: vi.fn<MealPlanService['getActive']>().mockReturnValue(of(null)),
        getPage: vi
            .fn<MealPlanService['getPage']>()
            .mockImplementation((_diet, page = 1, _limit, curated) =>
                of(cataloguePage(curated === false ? PERSONAL_PLAN : CURATED_PLAN, page)),
            ),
        getById: vi.fn<MealPlanService['getById']>().mockImplementation(id => of(id === PERSONAL_PLAN.id ? PERSONAL_PLAN : CURATED_PLAN)),
        adopt: vi.fn<MealPlanService['adopt']>().mockReturnValue(of(PERSONAL_PLAN)),
        deletePlan: vi.fn<MealPlanService['deletePlan']>(),
        previewShoppingList: vi
            .fn<MealPlanService['previewShoppingList']>()
            .mockReturnValue(of([{ name: 'Rice', amount: 250, unit: 'g' }])),
        generateShoppingList: vi.fn<MealPlanService['generateShoppingList']>(),
    };
    TestBed.configureTestingModule({
        providers: [
            provideRouter(
                [
                    { path: 'meal-plans', children: mealPlanRoutes },
                    { path: 'shopping-lists', component: MealPlanShoppingDestinationComponent },
                ],
                withComponentInputBinding(),
            ),
            provideTranslateTesting(),
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: MealPlanDiaryFacade, useValue: {} },
            {
                provide: MealPlanService,
                useValue: {
                    ...api,
                    getPage: (...args: Parameters<MealPlanService['getPage']>): ReturnType<MealPlanService['getPage']> =>
                        args[2] === 1 ? of(cataloguePage(PERSONAL_PLAN, 1)) : api.getPage(...args),
                },
            },
            { provide: PRODUCT_LOOKUP, useValue: vi.fn<ProductLookup>() },
            { provide: RECIPE_LOOKUP, useValue: { getById: getRecipe } },
        ],
    });
    return api;
}

function cataloguePage(plan: MealPlan, page: number): PageOf<MealPlanSummary> {
    return {
        data: [{ ...plan, totalRecipes: 0 }],
        page,
        limit: PAGE_SIZE,
        totalItems: PAGE_SIZE * (page - 1) + 1,
        totalPages: page,
    };
}

function pageHost(harness: RouterTestingHarness): HTMLElement {
    const host = harness.routeNativeElement;
    if (host === null) {
        throw new Error('Expected a rendered Meal Plans route');
    }
    return host;
}

function renderedAction(host: ParentNode, label: string): HTMLButtonElement {
    const action = Array.from(host.querySelectorAll('button')).find(
        button => button.getAttribute('aria-label') === label || button.querySelector('.fd-ui-button__label')?.textContent.trim() === label,
    );
    if (action === undefined) {
        throw new Error(`Expected rendered Meal Plans action ${label}`);
    }
    return action;
}

async function waitForPlanAsync(harness: RouterTestingHarness, plan: MealPlan): Promise<HTMLElement> {
    await vi.waitFor(() => {
        harness.detectChanges();
        expect(pageHost(harness).querySelector(TITLE)?.textContent).toBe(plan.name);
    });
    return pageHost(harness);
}

describe.each([
    {
        route: CATALOGUE_URL,
        label: 'MEAL_PLANS.TOUR.START_TOUR',
        tourId: 'meal-plans-list',
        step: { id: 'filters', target: '[data-tour-id="meal-plans-filters"]', title: 'MEAL_PLANS.TOUR.FILTERS_TITLE' },
    },
    {
        route: CURATED_PLAN_URL,
        label: 'MEAL_PLANS.DETAIL_TOUR.START_TOUR',
        tourId: 'meal-plan-detail',
        step: { id: 'header', target: '[data-tour-id="meal-plan-detail-header"]', title: 'MEAL_PLANS.DETAIL_TOUR.HEADER_TITLE' },
    },
])('Meal Plans help controls on $route', ({ route, label, tourId, step }) => {
    let help: HTMLButtonElement;
    let tour: FdTourService;

    beforeEach(async () => {
        setupMealPlans();
        const harness = await RouterTestingHarness.create(route);
        const host = pageHost(harness);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(host.querySelector(step.target)).not.toBeNull();
        });
        help = renderedAction(host, label);
        tour = TestBed.inject(FdTourService);
    });

    it(`reopens the completed ${tourId} guide from its visible help button`, () => {
        help.click();
        expect(tour.activeTour()?.id).toBe(tourId);
        expect(tour.activeStep()).toMatchObject(step);
        tour.complete();
        expect(tour.activeTour()).toBeNull();

        help.click();
        expect(tour.activeTour()?.id).toBe(tourId);
        expect(tour.activeStep()).toMatchObject(step);
        tour.close();
    });
});

describe('Meal plan route ownership', () => {
    it('clears the previously opened plan and confirmation for an invalid detail URL, then recovers on a valid URL', async () => {
        const api = setupMealPlans();
        const harness = await RouterTestingHarness.create(PERSONAL_PLAN_URL);
        const host = await waitForPlanAsync(harness, PERSONAL_PLAN);
        renderedAction(host, DELETE_ACTION).click();
        harness.detectChanges();
        expect(document.querySelector(DELETE_CONFIRMATION)).not.toBeNull();

        await harness.navigateByUrl(INVALID_PLAN_URL);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(pageHost(harness).querySelector(TITLE)).toBeNull();
            expect(pageHost(harness).textContent).toContain('MEAL_PLANS.DETAIL_UNAVAILABLE');
        });
        expect(document.querySelector(DELETE_CONFIRMATION)).toBeNull();
        expect(pageHost(harness).textContent).not.toContain(DELETE_ACTION);
        expect(pageHost(harness).textContent).not.toContain(SHOPPING_ACTION);
        expect(api.getById).toHaveBeenCalledExactlyOnceWith(PERSONAL_PLAN.id);
        expect(api.deletePlan).not.toHaveBeenCalled();

        await harness.navigateByUrl(CURATED_PLAN_URL);
        await waitForPlanAsync(harness, CURATED_PLAN);
        expect(api.getById.mock.calls).toEqual([[PERSONAL_PLAN.id], [CURATED_PLAN.id]]);
        expect(api.deletePlan).not.toHaveBeenCalled();
    });

    it('opens plan detail from a native link and preserves the selected catalogue query when going back', async () => {
        const api = setupMealPlans();
        const query = 'source=curated&dietType=Mediterranean&page=2&from=plan-review';
        const listUrl = `${CATALOGUE_URL}?${query}`;
        const harness = await RouterTestingHarness.create(listUrl);
        const router = TestBed.inject(Router);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(pageHost(harness).querySelector(CARD)?.textContent).toContain(CURATED_PLAN.name);
        });
        const card = pageHost(harness).querySelector<HTMLAnchorElement>(`${CARD} a`);
        if (card === null) {
            throw new Error('Expected a meal plan card in the filtered catalogue');
        }
        expect(card.getAttribute('href')).toBe(`${CURATED_PLAN_URL}?${query}&catalog=1`);
        card.click();
        const detail = await waitForPlanAsync(harness, CURATED_PLAN);
        expect(router.url).toBe(`${CURATED_PLAN_URL}?${query}&catalog=1`);
        expect(api.getPage).toHaveBeenCalledWith('Mediterranean', SECOND_PAGE, PAGE_SIZE, true);

        renderedAction(detail, BACK).click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(router.url).toBe(`${listUrl}&catalog=1`);
            expect(pageHost(harness).querySelector(CARD)?.textContent).toContain(CURATED_PLAN.name);
        });
        expect(renderedAction(pageHost(harness), 'MEAL_PLANS.DIET_FILTER').textContent).toContain('MEAL_PLANS.DIET_TYPE.MEDITERRANEAN');
        expect(api.getPage).toHaveBeenLastCalledWith('Mediterranean', SECOND_PAGE, PAGE_SIZE, true);
    });
});

describe('Meal plan adoption lifecycle', () => {
    it('keeps the curated detail on failure, unlocks its actions and opens saved plans after retry succeeds', async () => {
        const api = setupMealPlans();
        const firstWrite = new Subject<MealPlan>();
        api.adopt.mockReturnValueOnce(firstWrite);
        const harness = await RouterTestingHarness.create(CURATED_PLAN_URL);
        const router = TestBed.inject(Router);
        const detail = await waitForPlanAsync(harness, CURATED_PLAN);
        const adopt = renderedAction(detail, ADOPT);
        adopt.click();
        harness.detectChanges();

        expect(adopt.getAttribute('aria-busy')).toBe('true');
        expect(adopt.disabled).toBe(true);
        expect(renderedAction(detail, SHOPPING_ACTION).disabled).toBe(true);
        adopt.click();
        expect(api.adopt).toHaveBeenCalledExactlyOnceWith(CURATED_PLAN.id);

        firstWrite.error(new Error('Adoption temporarily unavailable'));
        harness.detectChanges();
        expect(detail.querySelector('[role="alert"]')?.textContent).toContain('MEAL_PLANS.ERROR_ADOPT');
        expect(router.url).toBe(CURATED_PLAN_URL);
        expect(adopt.disabled).toBe(false);
        adopt.click();

        await vi.waitFor(() => {
            harness.detectChanges();
            expect(router.url).toBe(SAVED_PLANS_URL);
            expect(pageHost(harness).querySelector(CARD)?.textContent).toContain(PERSONAL_PLAN.name);
        });
        expect(api.adopt.mock.calls).toEqual([[CURATED_PLAN.id], [CURATED_PLAN.id]]);
        expect(api.getPage).toHaveBeenLastCalledWith(undefined, 1, PAGE_SIZE, false);
        expect(pageHost(harness).textContent).not.toContain(CURATED_PLAN.name);
    });
});

function createListButton(): HTMLButtonElement {
    return renderedAction(document, 'MEAL_PLANS.UI.CREATE');
}

describe('Meal plan shopping preview', () => {
    const wholePlan = { fromDay: 1, dayCount: PLAN_DAYS };
    it.each([
        { plan: CURATED_PLAN, url: CURATED_PLAN_URL },
        { plan: PERSONAL_PLAN, url: PERSONAL_PLAN_URL },
    ])('previews $plan.name and creates the list only after confirmation, with retry after failure', async ({ plan, url }) => {
        const api = setupMealPlans();
        const firstWrite = new Subject<ShoppingList>();
        api.generateShoppingList.mockReturnValueOnce(firstWrite).mockReturnValueOnce(of(GENERATED_LIST));
        const harness = await RouterTestingHarness.create(url);
        const detail = await waitForPlanAsync(harness, plan);
        const router = TestBed.inject(Router);
        renderedAction(detail, SHOPPING_ACTION).click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(document.querySelector('fd-plan-shopping-dialog')?.textContent).toContain('Rice');
            expect(createListButton().disabled).toBe(false);
        });
        expect(api.previewShoppingList).toHaveBeenCalledExactlyOnceWith(plan.id, wholePlan);
        expect(api.generateShoppingList).not.toHaveBeenCalled();
        createListButton().click();
        createListButton().click();
        expect(api.generateShoppingList).toHaveBeenCalledExactlyOnceWith(plan.id, wholePlan);
        firstWrite.error(new Error('Creation temporarily unavailable'));
        harness.detectChanges();
        expect(router.url).toBe(url);
        expect(detail.querySelector(TITLE)?.textContent).toBe(plan.name);
        await vi.waitFor(() => {
            expect(createListButton().disabled).toBe(false);
        });
        createListButton().click();
        expect(api.generateShoppingList).toHaveBeenCalledTimes(2);
        expect(api.generateShoppingList).toHaveBeenLastCalledWith(plan.id, wholePlan);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(router.url).toBe(`${SHOPPING_URL}?listId=${GENERATED_LIST.id}`);
            expect(pageHost(harness).querySelector('h1')?.textContent).toBe('Shopping lists opened');
        });
    });

    it('cancels an obsolete preview without creating a list on a different plan', async () => {
        const api = setupMealPlans();
        const pending = new Subject<Array<{ name: string }>>();
        api.previewShoppingList.mockReturnValueOnce(pending);
        const harness = await RouterTestingHarness.create(CURATED_PLAN_URL);
        const first = await waitForPlanAsync(harness, CURATED_PLAN);
        renderedAction(first, SHOPPING_ACTION).click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(pending.observed).toBe(true);
            expect(createListButton().disabled).toBe(true);
        });
        await harness.navigateByUrl(PERSONAL_PLAN_URL);
        const current = await waitForPlanAsync(harness, PERSONAL_PLAN);
        await vi.waitFor(() => {
            expect(pending.observed).toBe(false);
        });
        expect(TestBed.inject(Router).url).toBe(PERSONAL_PLAN_URL);
        expect(renderedAction(current, SHOPPING_ACTION).disabled).toBe(false);
        expect(api.generateShoppingList).not.toHaveBeenCalled();
    });

    it.each([
        ['MealPlan.RecipeUnavailable', 'MEAL_PLANS.UI.RECIPE_UNAVAILABLE'],
        ['MealPlan.NoIngredients', 'MEAL_PLANS.UI.NO_PRODUCTS'],
    ])('blocks creation and explains %s', async (error, key) => {
        const api = setupMealPlans();
        api.previewShoppingList.mockReturnValueOnce(
            throwError(() => new HttpErrorResponse({ status: HttpStatusCode.BadRequest, error: { error } })),
        );
        const harness = await RouterTestingHarness.create(CURATED_PLAN_URL);
        const detail = await waitForPlanAsync(harness, CURATED_PLAN);
        renderedAction(detail, SHOPPING_ACTION).click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(document.querySelector('fd-plan-shopping-dialog [role="alert"]')?.textContent).toContain(key);
            expect(createListButton().disabled).toBe(true);
        });
        expect(api.generateShoppingList).not.toHaveBeenCalled();
    });
});

describe('Meal plan builder entry', () => {
    it('opens the blank builder from the catalogue without resolving a plan named new', async () => {
        const api = setupMealPlans();
        TestBed.overrideProvider(NUTRITION_GOAL_LOOKUP, { useValue: () => of(null) });
        const harness = await RouterTestingHarness.create(CATALOGUE_URL);
        renderedAction(pageHost(harness), 'MEAL_PLANS.RECIPE.CREATE').click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(TestBed.inject(Router).url).toBe('/meal-plans/new');
            expect(pageHost(harness).querySelector('fd-builder-slot')).toBeInstanceOf(HTMLElement);
        });
        expect(api.getById).not.toHaveBeenCalled();
    });
});

describe('Meal plan catalogue entry', () => {
    it('opens the inactive saved copy before date selection when the catalog has a longer version', async () => {
        const api = setupMealPlans();
        const shortDuration = 3;
        const copy = { ...PERSONAL_PLAN, durationDays: planDurationDaysFromStored(shortDuration) };
        api.getById
            .mockReturnValueOnce(of({ ...CURATED_PLAN, isActive: false, savedPlanId: PERSONAL_PLAN.id }))
            .mockReturnValueOnce(of(copy));
        const harness = await RouterTestingHarness.create(`${CURATED_PLAN_URL}?catalog=1`);
        const host = await waitForPlanAsync(harness, copy);
        expect(TestBed.inject(Router).url).toBe(`${PERSONAL_PLAN_URL}?catalog=1`);
        expect(host.textContent).not.toContain(CURATED_PLAN.name);
        renderedAction(host, 'MEAL_PLANS.UI.START').click();
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(document.querySelector('fd-plan-date-dialog')?.textContent).toContain(copy.name);
        });
    });

    it('replaces a bookmarked active template with its personal copy before exposing any action', async () => {
        const api = setupMealPlans();
        const copy = new Subject<MealPlan>();
        api.getById
            .mockReturnValueOnce(of({ ...CURATED_PLAN, isActive: true, savedPlanId: PERSONAL_PLAN.id, startDate: '2026-12-29' }))
            .mockReturnValueOnce(copy);
        const harness = await RouterTestingHarness.create(`${CURATED_PLAN_URL}?source=saved`);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(api.getById).toHaveBeenLastCalledWith(PERSONAL_PLAN.id);
            expect(pageHost(harness).querySelector(TITLE)).toBeNull();
            expect(pageHost(harness).querySelector('fd-meal-plan-detail-header')).toBeNull();
        });
        copy.next(PERSONAL_PLAN);
        copy.complete();
        await waitForPlanAsync(harness, PERSONAL_PLAN);
        const router = TestBed.inject(Router);
        expect(router.url).toBe(`${PERSONAL_PLAN_URL}?source=saved`);
        expect(router.lastSuccessfulNavigation()?.extras.replaceUrl).toBe(true);
        expect(api.getById).toHaveBeenCalledTimes(2);
    });

    it('does not expose active template actions when its copy ID is missing', async () => {
        const api = setupMealPlans();
        api.getById.mockReturnValue(of({ ...CURATED_PLAN, isActive: true, savedPlanId: null }));
        const harness = await RouterTestingHarness.create(CURATED_PLAN_URL);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(pageHost(harness).textContent).toContain('MEAL_PLANS.DETAIL_UNAVAILABLE');
        });
        expect(api.getById).toHaveBeenCalledTimes(1);
    });

    it('opens only the active personal plan on an unfiltered entry', async () => {
        const api = setupMealPlans();
        api.getActive.mockReturnValue(of(PERSONAL_PLAN));
        const harness = await RouterTestingHarness.create(CATALOGUE_URL);
        await waitForPlanAsync(harness, PERSONAL_PLAN);

        const router = TestBed.inject(Router);
        expect(router.url).toBe(PERSONAL_PLAN_URL);
        expect(router.lastSuccessfulNavigation()?.extras.replaceUrl).toBe(true);
        expect(api.getPage).not.toHaveBeenCalled();
        expect(api.getById).toHaveBeenCalledExactlyOnceWith(PERSONAL_PLAN.id);
    });

    it.each(['catalog=1', 'source=curated', 'dietType=Mediterranean'])('keeps an explicit catalogue visit with %s', async query => {
        const api = setupMealPlans();
        api.getActive.mockReturnValue(of(PERSONAL_PLAN));
        api.getPage.mockReturnValue(of(cataloguePage({ ...CURATED_PLAN, isActive: true, savedPlanId: PERSONAL_PLAN.id }, 1)));
        const harness = await RouterTestingHarness.create(`${CATALOGUE_URL}?${query}`);
        await vi.waitFor(() => {
            harness.detectChanges();
            const host = pageHost(harness);
            expect(host.querySelector('.meal-plans-list__welcome')).toBeNull();
            expect(host.querySelector(`${CARD} a`)?.getAttribute('href')).toContain(`${PERSONAL_PLAN_URL}?`);
            expect(host.querySelector(`${CARD} button`)?.getAttribute('aria-pressed')).toBe('true');
        });
        renderedAction(pageHost(harness), 'MEAL_PLANS.CATALOG_UI.ACTIVE').click();
        await waitForPlanAsync(harness, PERSONAL_PLAN);
        expect(api.getById).toHaveBeenCalledExactlyOnceWith(PERSONAL_PLAN.id);
    });
});

describe('Meal plan catalogue bookmarks', () => {
    it('saves once and removes only the personal copy after confirmation', async () => {
        const api = setupMealPlans();
        const saving = new Subject<MealPlan>();
        api.adopt.mockReturnValueOnce(saving);
        api.deletePlan.mockReturnValue(of(undefined));
        api.getPage
            .mockReturnValueOnce(of(cataloguePage(CURATED_PLAN, 1)))
            .mockReturnValueOnce(of(cataloguePage({ ...CURATED_PLAN, savedPlanId: PERSONAL_PLAN.id }, 1)));
        const harness = await RouterTestingHarness.create(CATALOGUE_URL);
        const host = pageHost(harness);
        const save = await vi.waitFor(() => {
            harness.detectChanges();
            expect(host.querySelector('.meal-plans-list__welcome')).toBeInstanceOf(HTMLElement);
            return renderedAction(host, 'MEAL_PLANS.CATALOG_UI.SAVE');
        });
        save.click();
        save.click();
        harness.detectChanges();
        expect(save.disabled).toBe(true);
        expect(api.adopt).toHaveBeenCalledExactlyOnceWith(CURATED_PLAN.id);
        saving.next(PERSONAL_PLAN);
        saving.complete();
        const remove = await vi.waitFor(() => {
            harness.detectChanges();
            return renderedAction(host, 'MEAL_PLANS.CATALOG_UI.REMOVE');
        });
        remove.click();
        await clickDeleteConfirmationAsync('CONFIRM_DELETE.CANCEL');
        expect(api.deletePlan).not.toHaveBeenCalled();
        remove.click();
        await clickDeleteConfirmationAsync(DELETE_ACTION);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(renderedAction(host, 'MEAL_PLANS.CATALOG_UI.SAVE').disabled).toBe(false);
        });
        expect(api.deletePlan).toHaveBeenCalledExactlyOnceWith(PERSONAL_PLAN.id, 'none');
        expect(api.getById).not.toHaveBeenCalled();
    });
});

describe('Meal plan catalogue recovery', () => {
    it('keeps the catalogue available if checking the active schedule fails', async () => {
        const api = setupMealPlans();
        api.getActive.mockReturnValue(throwError(() => new Error('Schedule unavailable')));
        const harness = await RouterTestingHarness.create(CATALOGUE_URL);
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(pageHost(harness).querySelector(CARD)?.textContent).toContain(CURATED_PLAN.name);
        });
        expect(TestBed.inject(Router).url).toBe(CATALOGUE_URL);
    });

    it('retries the selected catalogue page and lets the user clear a filter after the page becomes empty', async () => {
        const api = setupMealPlans();
        const firstPage = new Subject<PageOf<MealPlanSummary>>();
        api.getPage
            .mockImplementation((_diet, page = 1, _limit, curated) =>
                of(curated === true ? cataloguePage(CURATED_PLAN, page) : emptyCataloguePage(page)),
            )
            .mockReturnValueOnce(firstPage);
        const harness = await RouterTestingHarness.create('/meal-plans?source=saved&dietType=Mediterranean&page=2&from=dashboard');
        const router = TestBed.inject(Router);
        const host = pageHost(harness);

        await vi.waitFor(() => {
            expect(api.getPage).toHaveBeenCalledExactlyOnceWith('Mediterranean', SECOND_PAGE, PAGE_SIZE, false);
        });
        firstPage.error(new Error('Meal plan catalogue temporarily unavailable'));
        await vi.waitFor(() => {
            harness.detectChanges();
            expect(host.querySelector('[role="alert"]')?.textContent).toContain('MEAL_PLANS.ERROR_LOAD');
        });
        renderedAction(host, 'MEAL_PLANS.RETRY').click();

        await vi.waitFor(() => {
            harness.detectChanges();
            expect(api.getPage.mock.calls).toEqual([
                ['Mediterranean', SECOND_PAGE, PAGE_SIZE, false],
                ['Mediterranean', SECOND_PAGE, PAGE_SIZE, false],
                ['Mediterranean', 1, PAGE_SIZE, false],
            ]);
            expect(router.parseUrl(router.url).queryParams).toEqual({
                source: 'saved',
                dietType: 'Mediterranean',
                from: 'dashboard',
                catalog: '1',
            });
            expect(host.querySelector('[role="alert"]')).toBeNull();
            expect(host.querySelector('.meal-plans-list__empty')?.textContent).toContain('MEAL_PLANS.EMPTY_FILTERED');
        });
        renderedAction(host, 'MEAL_PLANS.RESET_FILTER').click();

        await vi.waitFor(() => {
            harness.detectChanges();
            expect(api.getPage).toHaveBeenLastCalledWith(undefined, 1, PAGE_SIZE, false);
            expect(router.parseUrl(router.url).queryParams).toEqual({ source: 'saved', from: 'dashboard', catalog: '1' });
            expect(host.querySelector('.meal-plans-list__empty')?.textContent).toContain('MEAL_PLANS.CATALOG_UI.EMPTY_MINE');
        });
        const curated = Array.from(host.querySelectorAll<HTMLButtonElement>('button[role="radio"]')).find(
            radio => radio.textContent.trim() === 'MEAL_PLANS.CATALOG_UI.CATALOG',
        );
        if (curated === undefined) {
            throw new Error('Expected the curated meal plan source radio');
        }
        curated.click();

        await vi.waitFor(() => {
            harness.detectChanges();
            expect(api.getPage).toHaveBeenLastCalledWith(undefined, 1, PAGE_SIZE, true);
            expect(router.parseUrl(router.url).queryParams).toEqual({ source: 'curated', from: 'dashboard', catalog: '1' });
            expect(curated.getAttribute('aria-checked')).toBe('true');
            expect(host.querySelector(CARD)?.textContent).toContain(CURATED_PLAN.name);
        });
    });
});

describe('Meal plan removal and recovery', () => {
    it('keeps a personal plan after cancellation and a failed delete, then returns to the saved catalogue after retry', async () => {
        const api = setupMealPlans();
        const firstDelete = new Subject<void>();
        api.deletePlan.mockReturnValueOnce(firstDelete).mockReturnValueOnce(of(undefined));
        api.getPage.mockImplementation((_diet, page = 1) => of(emptyCataloguePage(page)));
        const planUrl = '/meal-plans/personal?source=saved';
        const harness = await RouterTestingHarness.create(planUrl);
        const router = TestBed.inject(Router);
        const detail = await waitForPlanAsync(harness, PERSONAL_PLAN);
        const remove = renderedAction(detail, DELETE_ACTION);

        remove.click();
        await clickDeleteConfirmationAsync('CONFIRM_DELETE.CANCEL');
        expect(api.deletePlan).not.toHaveBeenCalled();
        expect(router.url).toBe(planUrl);
        expect(detail.querySelector(TITLE)?.textContent).toBe(PERSONAL_PLAN.name);

        remove.click();
        await clickDeleteConfirmationAsync(DELETE_ACTION);
        harness.detectChanges();
        expect(remove.disabled).toBe(true);
        expect(remove.getAttribute('aria-busy')).toBe('true');
        expect(renderedAction(detail, SHOPPING_ACTION).disabled).toBe(true);
        expect(api.deletePlan).toHaveBeenCalledExactlyOnceWith(PERSONAL_PLAN.id, 'none');

        firstDelete.error(new Error('Meal plan removal temporarily unavailable'));
        harness.detectChanges();
        expect(remove.disabled).toBe(false);
        expect(detail.querySelector('[role="alert"]')?.textContent).toContain('MEAL_PLANS.ERROR_DELETE');
        expect(detail.querySelector(TITLE)?.textContent).toBe(PERSONAL_PLAN.name);
        remove.click();
        await clickDeleteConfirmationAsync(DELETE_ACTION);

        await vi.waitFor(() => {
            harness.detectChanges();
            expect(router.url).toBe(`${SAVED_PLANS_URL}&catalog=1`);
            expect(pageHost(harness).querySelector('.meal-plans-list__empty')?.textContent).toContain('MEAL_PLANS.CATALOG_UI.EMPTY_MINE');
        });
        expect(api.deletePlan.mock.calls).toEqual([
            [PERSONAL_PLAN.id, 'none'],
            [PERSONAL_PLAN.id, 'none'],
        ]);
    });
});

function emptyCataloguePage(page: number): PageOf<MealPlanSummary> {
    return { data: [], page, limit: PAGE_SIZE, totalItems: 0, totalPages: 0 };
}

async function clickDeleteConfirmationAsync(label: string): Promise<void> {
    const action = await vi.waitFor(() => {
        const dialog = document.querySelector(DELETE_CONFIRMATION);
        if (dialog === null) {
            throw new Error('Expected the rendered delete confirmation');
        }
        return renderedAction(dialog, label);
    });
    action.click();
}

describe('Meal plan diary entry handoff recovery', () => {
    it('keeps a meal available to retry after its recipe fails to load', async () => {
        const planned = mealPlanRecipe('recovered-lunch', 'Planned lunch');
        const plan = planWithRecipe(CURATED_PLAN, planned, 'Lunch');
        const lookup = new Subject<Recipe | null>();
        const getRecipe = vi.fn<RecipeLookup['getById']>().mockReturnValueOnce(lookup).mockReturnValueOnce(of(planned));
        const api = setupMealPlans(getRecipe);
        api.getById.mockReturnValueOnce(of(plan));
        const harness = await RouterTestingHarness.create(CURATED_PLAN_URL);
        const detail = await waitForPlanAsync(harness, plan);
        const add = renderedAction(detail, ADD_TO_DIARY);
        const draft = TestBed.inject(QuickMealService);

        add.click();
        harness.detectChanges();
        expect(add.disabled).toBe(true);
        lookup.error(new Error('Recipe module unavailable'));
        harness.detectChanges();

        expect(draft.items()).toEqual([]);
        expect(detail.querySelector('[role="alert"]')?.textContent).toContain('MEAL_PLANS.ERROR_ADD_MEAL');
        expect(add.disabled).toBe(false);
        add.click();
        harness.detectChanges();

        expect(getRecipe.mock.calls).toEqual([[planned.id], [planned.id]]);
        expect(draft.items()).toMatchObject([{ recipe: planned, amount: PLANNED_SERVINGS }]);
        expect(detail.querySelector('[role="alert"]')).toBeNull();
    });
});

describe('Meal plan diary handoff for an older serving quantity', () => {
    const halfServing = 0.5;
    it.each([
        { servings: halfServing, amounts: [halfServing] },
        { servings: -1, amounts: [] },
    ])('does not substitute one serving for a stored quantity of $servings', async ({ servings, amounts }) => {
        const planned = mealPlanRecipe('stored-portion', 'Planned soup');
        const plan = planWithRecipe(CURATED_PLAN, planned, 'Lunch', servings);
        const getRecipe = vi.fn<RecipeLookup['getById']>().mockReturnValue(of(planned));
        const api = setupMealPlans(getRecipe);
        api.getById.mockReturnValueOnce(of(plan));
        const harness = await RouterTestingHarness.create(CURATED_PLAN_URL);
        const detail = await waitForPlanAsync(harness, plan);

        renderedAction(detail, ADD_TO_DIARY).click();
        harness.detectChanges();

        const draft = TestBed.inject(QuickMealService);
        expect(getRecipe).toHaveBeenCalledExactlyOnceWith(planned.id);
        expect(draft.items().map(item => item.amount)).toEqual(amounts);
    });

    it('saves one serving when an older planned recipe has a zero quantity', async () => {
        const planned = mealPlanRecipe('legacy-portion', 'Planned soup');
        const plan = planWithRecipe(CURATED_PLAN, planned, 'Lunch', 0);
        const getRecipe = vi.fn<RecipeLookup['getById']>().mockReturnValue(of(planned));
        const api = setupMealPlans(getRecipe);
        api.getById.mockReturnValueOnce(of(plan));
        const harness = await RouterTestingHarness.create(CURATED_PLAN_URL);
        const detail = await waitForPlanAsync(harness, plan);

        renderedAction(detail, ADD_TO_DIARY).click();
        harness.detectChanges();

        const draft = TestBed.inject(QuickMealService);
        expect(draft.items()).toMatchObject([{ recipe: planned, amount: 1 }]);
        expect(detail.querySelector('[role="alert"]')).toBeNull();
        draft.saveDraft();

        const request = TestBed.inject(HttpTestingController).expectOne(
            candidate => candidate.method === 'POST' && candidate.url.endsWith('/api/v1/meals'),
        );
        expect(request.request.body).toMatchObject({
            mealType: 'LUNCH',
            items: [{ recipeId: planned.id, productId: null, amount: 1 }],
        });
        request.flush({
            id: 'saved-legacy-portion',
            date: '2026-05-14T12:00:00Z',
            totalCalories: 0,
            totalProteins: 0,
            totalFats: 0,
            totalCarbs: 0,
            totalFiber: 0,
            totalAlcohol: 0,
            isNutritionAutoCalculated: true,
            items: [],
        });
        expect(draft.hasItems()).toBe(false);
    });
});

describe('Meal plan diary entry handoff', () => {
    it('preserves a diary draft added during recipe loading, then retries with the planned servings and a legacy meal type', async () => {
        const planned = mealPlanRecipe('planned-salad', 'Planned salad');
        const existing = mealPlanRecipe('existing-soup', 'Current diary soup');
        const plan = planWithRecipe(CURATED_PLAN, planned, 'legacy-supper');
        const lookup = new Subject<Recipe | null>();
        const getRecipe = vi.fn<RecipeLookup['getById']>().mockReturnValueOnce(lookup).mockReturnValueOnce(of(planned));
        const api = setupMealPlans(getRecipe);
        api.getById.mockReturnValueOnce(of(plan));
        const harness = await RouterTestingHarness.create(CURATED_PLAN_URL);
        const detail = await waitForPlanAsync(harness, plan);
        const add = renderedAction(detail, ADD_TO_DIARY);
        const draft = TestBed.inject(QuickMealService);
        add.click();
        harness.detectChanges();
        expect(add.disabled).toBe(true);
        expect(add.getAttribute('aria-busy')).toBe('true');
        expect(getRecipe).toHaveBeenCalledExactlyOnceWith(planned.id);

        draft.addRecipe(existing);
        draft.updateDetails({ comment: 'Keep my existing diary draft', mealType: 'DINNER' });
        lookup.next(planned);
        lookup.complete();
        harness.detectChanges();
        expect(detail.querySelector('[role="alert"]')?.textContent).toContain('MEAL_PLANS.FINISH_DRAFT');
        expect(add.disabled).toBe(true);
        expect(draft.items()).toMatchObject([{ recipe: existing }]);
        expect(draft.details()).toMatchObject({ comment: 'Keep my existing diary draft', mealType: 'DINNER' });

        draft.clear();
        harness.detectChanges();
        expect(add.disabled).toBe(false);
        add.click();
        harness.detectChanges();
        expect(getRecipe.mock.calls).toEqual([[planned.id], [planned.id]]);
        expect(draft.items()).toMatchObject([{ recipe: planned, amount: PLANNED_SERVINGS }]);
        expect(draft.details().mealType).toBe('OTHER');
        expect(detail.querySelector('[role="alert"]')).toBeNull();
        expect(TestBed.inject(Router).url).toBe(CURATED_PLAN_URL);
    });

    it('cancels an obsolete recipe lookup when opening another plan and adds only the newly selected meal', async () => {
        const oldRecipe = mealPlanRecipe('old-lunch', 'Former planned lunch');
        const nextRecipe = mealPlanRecipe('new-lunch', 'Current planned lunch');
        const oldPlan = planWithRecipe(CURATED_PLAN, oldRecipe, 'Lunch');
        const nextPlan = planWithRecipe(PERSONAL_PLAN, nextRecipe, 'Lunch');
        const obsolete = new Subject<Recipe | null>();
        const getRecipe = vi.fn<RecipeLookup['getById']>().mockReturnValueOnce(obsolete).mockReturnValueOnce(of(nextRecipe));
        const api = setupMealPlans(getRecipe);
        api.getById.mockReturnValueOnce(of(oldPlan)).mockReturnValueOnce(of(nextPlan));
        const harness = await RouterTestingHarness.create(CURATED_PLAN_URL);
        renderedAction(await waitForPlanAsync(harness, oldPlan), ADD_TO_DIARY).click();
        expect(obsolete.observed).toBe(true);

        await harness.navigateByUrl(PERSONAL_PLAN_URL);
        const detail = await waitForPlanAsync(harness, nextPlan);
        expect(obsolete.observed).toBe(false);
        obsolete.next(oldRecipe);
        obsolete.complete();
        const draft = TestBed.inject(QuickMealService);
        expect(draft.items()).toEqual([]);
        expect(detail.querySelector('[role="alert"]')).toBeNull();

        renderedAction(detail, ADD_TO_DIARY).click();
        harness.detectChanges();
        expect(getRecipe.mock.calls).toEqual([[oldRecipe.id], [nextRecipe.id]]);
        expect(draft.items()).toMatchObject([{ recipe: nextRecipe, amount: PLANNED_SERVINGS }]);
        expect(draft.details().mealType).toBe('LUNCH');
    });
});

function mealPlanRecipe(id: string, name: string): Recipe {
    return {
        id: entityId<'recipe'>(id),
        name,
        servings: PLANNED_SERVINGS,
        visibility: RecipeVisibility.Private,
        usageCount: 0,
        createdAt: utcInstant('2026-05-14T08:00:00Z'),
        isOwnedByCurrentUser: true,
        isNutritionAutoCalculated: true,
        steps: [],
    };
}

function planWithRecipe(plan: MealPlan, recipe: Recipe, mealType: string, servings = PLANNED_SERVINGS): MealPlan {
    return {
        ...plan,
        days: [
            {
                id: entityId<'meal-plan-day'>(`${plan.id}-day`),
                dayNumber: planDayNumberFromStored(1),
                meals: [
                    {
                        id: entityId<'meal-plan-meal'>(`${plan.id}-meal`),
                        mealType: plannedMealTypeFromStored(mealType),
                        recipeId: recipe.id,
                        recipeName: recipe.name,
                        servings: plannedServingsFromStored(servings),
                    },
                ],
            },
        ],
    };
}
