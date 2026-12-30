import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { UserService } from '../../../../shared/api/user.service';
import { MealPlanDiaryFacade } from '../../lib/meal-plan-diary.facade';
import { menuDays, shiftDay } from '../../lib/plan-calendar';
import { PlanMenuFacade } from '../../lib/plan-menu.facade';

const TEST_PLAN_DURATION_DAYS = 7;

import { waitForAsyncTasksAsync } from '../../../../../testing/async-testing';
import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { MeasurementUnit } from '../../../../shared/models/product.data';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { MealPlanFacade } from '../../lib/meal-plan.facade';
import type { MealPlan } from '../../models/meal-plan.data';
import {
    planDayNumberFromStored,
    planDurationDaysFromStored,
    plannedMealTypeFromStored,
    plannedServingsFromStored,
} from '../../models/meal-plan-values';
import { MealPlanDetailPageComponent } from './meal-plan-detail-page';
import { PlanTotalsComponent } from './plan-totals';
import { PlanWeekComponent } from './plan-week';

describe('MealPlanDetailPageComponent route reuse', () => {
    it('loads and acts on the current plan when Angular reuses the detail route', async () => {
        const facade = createFacadeStub(null);
        facade.loadPlan.mockImplementation(id => {
            facade.selectedPlan.set(id === null ? null : { ...createMealPlan(), id, name: id, isCurated: false });
        });
        const closed = new Subject<boolean>();
        const deleteDialog = {
            afterClosed: (): Subject<boolean> => closed,
            close: vi.fn(() => {
                closed.complete();
            }),
        };
        TestBed.configureTestingModule({
            imports: [MealPlanDetailPageComponent],
            providers: [
                provideTranslateTesting(),
                provideRouter([{ path: 'meal-plans/:id', component: MealPlanDetailPageComponent }], withComponentInputBinding()),
                { provide: FdUiDialogService, useValue: { open: vi.fn(() => deleteDialog) } },
            ],
        });
        TestBed.overrideComponent(MealPlanDetailPageComponent, {
            set: {
                providers: [
                    PlanMenuFacade,
                    { provide: UserService, useValue: { user: signal(null) } },
                    { provide: MealPlanDiaryFacade, useValue: {} },
                    { provide: MealPlanFacade, useValue: facade },
                ],
            },
        });
        const harness = await RouterTestingHarness.create();
        const first = await harness.navigateByUrl('/meal-plans/plan-1', MealPlanDetailPageComponent);
        first['confirmDeletePlan']();
        await harness.navigateByUrl('/meal-plans/plan-1?from=notice', MealPlanDetailPageComponent);
        expect(deleteDialog.close).not.toHaveBeenCalled();

        const second = await harness.navigateByUrl('/meal-plans/plan-2', MealPlanDetailPageComponent);

        expect(second).toBe(first);
        expect(deleteDialog.close).toHaveBeenCalledOnce();
        expect(facade.loadPlan.mock.calls).toEqual([['plan-1'], ['plan-2']]);
        second['adopt']();
        expect(facade.adopt).toHaveBeenCalledWith('plan-2', expect.any(Function));
        await harness.navigateByUrl('/meal-plans/plan-2?from=notice', MealPlanDetailPageComponent);
        expect(facade.loadPlan).toHaveBeenCalledTimes(2);
    });
});

describe('Meal plan schedule and shopping navigation', () => {
    it.each([null, 'plan-1', 'replacement'])('handles the confirmed schedule destination %s only once', result => {
        const plan = createMealPlan();
        const facade = createFacadeStub(plan);
        const router = createRouterStub();
        const closed = new Subject<string | null>();
        const component = createComponent(facade, plan.id, router, closed);
        const open = vi.spyOn(TestBed.inject(FdUiDialogService), 'open');
        facade.pendingAction.set('delete');
        component['schedule']();
        expect(open).not.toHaveBeenCalled();
        facade.pendingAction.set(null);
        component['schedule'](result === null);
        component['schedule']();
        expect(open).toHaveBeenCalledOnce();
        closed.next(result);
        if (result === plan.id) {
            expect(facade.retryPlan).toHaveBeenCalledOnce();
            expect(router.navigate).not.toHaveBeenCalled();
        } else if (result === null) {
            expect(router.navigate).toHaveBeenCalledWith(['/meal-plans'], { queryParams: { catalog: '1' }, queryParamsHandling: 'merge' });
        } else {
            expect(router.navigate).toHaveBeenCalledWith(['/meal-plans', result], { replaceUrl: true, queryParamsHandling: 'preserve' });
        }
    });

    it('goes to all lists when creation returns no specific destination', () => {
        const plan = createMealPlan();
        const router = createRouterStub();
        const closed = new Subject<string>();
        const component = createComponent(createFacadeStub(plan), plan.id, router, closed);
        component['shopping']();
        closed.next('');
        expect(router.navigate).toHaveBeenCalledExactlyOnceWith(['/shopping-lists']);
    });
});

describe('Meal plan product diary access', () => {
    it.each(['editable', 'noRevision', 'unavailable'])('opens a scheduled product in %s mode and refreshes its diary source', state => {
        const sample = createMealPlan();
        const product = {
            id: entityId<'meal-plan-product'>('planned'),
            productId: entityId<'product'>('rice'),
            name: 'Rice',
            mealType: plannedMealTypeFromStored('Lunch'),
            unit: MeasurementUnit.G,
            amount: 200,
            baseAmount: 100,
            measurementRevision: state === 'noRevision' ? undefined : 0,
        };
        const plan = {
            ...sample,
            isCurated: false,
            isActive: true,
            startDate: '2099-12-31',
            days: [{ ...requiredItem(sample.days, 0), meals: [], products: [product] }],
        };
        const facade = createFacadeStub(plan);
        const closed = new Subject<string>();
        if (state === 'unavailable') {
            facade.productDiary.mockReturnValue(throwError(() => new Error('offline')));
        }
        const component = createComponent(facade, plan.id, createRouterStub(), closed);
        const open = vi.spyOn(TestBed.inject(FdUiDialogService), 'open');
        TestBed.tick();
        const day = component['menu'].day();
        const item = requiredItem(day?.products, 0);
        component['productEntry'](item);
        component['productEntry'](item);
        expect(open).toHaveBeenCalledOnce();
        expect(requiredItem(open.mock.calls, 0)[1]).toMatchObject({
            data: { product: item, date: plan.startDate, caption: day?.caption, readonly: state !== 'editable' },
        });
        closed.next(state === 'editable' ? 'reloadDiary' : 'reloadPlan');
        TestBed.tick();
        expect(facade.productDiary).toHaveBeenCalledTimes(state === 'editable' ? 2 : 1);
        expect(facade.retryPlan).toHaveBeenCalledTimes(state === 'editable' ? 0 : 1);
    });
});

describe('Meal plan diary access', () => {
    it('requires a selected plan and day and opens a read-only preview without a schedule', () => {
        const plan = createMealPlan();
        const facade = createFacadeStub(null);
        const closed = new Subject<string>();
        const component = createComponent(facade, plan.id, createRouterStub(), closed);
        const open = vi.spyOn(TestBed.inject(FdUiDialogService), 'open');
        const meal = requiredItem(requiredItem(menuDays(plan, '', 'en', []), 0).meals, 0);
        component['schedule']();
        component['entry'](meal);
        expect(component['menu'].selected()).toBe(1);
        expect(component['menu'].range()).toBe('');
        expect(open).not.toHaveBeenCalled();
        facade.selectedPlan.set(plan);
        component['menu'].selected.set(0);
        component['entry'](meal);
        expect(open).not.toHaveBeenCalled();
        component['menu'].pick(1);
        component['entry'](meal);
        component['entry'](meal);
        expect(open).toHaveBeenCalledOnce();
        expect(requiredItem(open.mock.calls, 0)[1]).toMatchObject({ data: { meal, date: '', caption: 'MEAL_PLANS.DAY', readonly: true } });
        closed.next('reloadPlan');
        expect(facade.retryPlan).toHaveBeenCalledOnce();
    });

    it.each(['editable', 'noRevision', 'unavailable'])('uses the dated meal and checks access to the diary entry for %s', state => {
        const plan = { ...createMealPlan(), isCurated: false, isActive: true, startDate: '2099-12-31' };
        const facade = createFacadeStub(plan);
        const closed = new Subject<string>();
        facade.diary.mockReturnValue(state === 'unavailable' ? throwError(() => new Error('offline')) : of([]));
        const component = createComponent(facade, plan.id, createRouterStub(), closed);
        const menu = component['menu'];
        TestBed.tick();
        const day = menu.day();
        if (day === null) {
            throw new Error('Missing start day');
        }
        const meal = { ...requiredItem(day.meals, 0), recipeServingRevision: state === 'noRevision' ? null : 'revision-1' };
        const open = vi.spyOn(TestBed.inject(FdUiDialogService), 'open');
        component['entry'](meal);
        expect(open).toHaveBeenCalledOnce();
        expect(requiredItem(open.mock.calls, 0)[1]).toMatchObject({
            data: { date: plan.startDate, caption: day.caption, readonly: state !== 'editable' },
        });
        expect(menu.status()).toBe('UPCOMING');
        expect(menu.range()).not.toBe('');
        closed.next('reloadDiary');
        TestBed.tick();
        expect(facade.diary).toHaveBeenCalledTimes(2);
        expect(facade.retryPlan).not.toHaveBeenCalled();
    });

    it('keeps a selected day on refresh and resets it when a schedule starts or ends', () => {
        const sample = createMealPlan();
        const first = requiredItem(sample.days, 0);
        const plan = {
            ...sample,
            days: [first, { ...first, id: entityId<'meal-plan-day'>('day-2'), dayNumber: planDayNumberFromStored(2), meals: [] }],
        };
        const facade = createFacadeStub(plan);
        const menu = createComponent(facade, plan.id)['menu'];
        expect(menu.status()).toBe('PREVIEW');
        expect(menu.visibleDay()).toBeNull();
        menu.pick(2);
        menu.pick(0);
        menu.pick(TEST_PLAN_DURATION_DAYS + 1);
        expect(menu.visibleDay()?.number).toBe(2);
        facade.selectedPlan.set({ ...plan });
        expect(menu.selected()).toBe(2);
        expect(menu.view()).toBe('week');
        facade.selectedPlan.set({ ...plan, isActive: true, startDate: menu.today() });
        expect(menu.status()).toBe('ACTIVE');
        expect(menu.selected()).toBe(1);
        facade.selectedPlan.set({ ...plan, isActive: true, startDate: shiftDay(menu.today(), -TEST_PLAN_DURATION_DAYS) });
        expect(menu.status()).toBe('ENDED');
        expect(menu.selected()).toBe(TEST_PLAN_DURATION_DAYS);
    });
});

describe('Opening an edited meal plan', () => {
    it('waits for the refreshed plan before selecting the saved day and consumes the request once', () => {
        const sample = createMealPlan();
        const first = requiredItem(sample.days, 0);
        const plan = {
            ...sample,
            isCurated: false,
            revision: 'original',
            days: [first, { ...first, id: entityId<'meal-plan-day'>('day-2'), dayNumber: planDayNumberFromStored(2), meals: [] }],
        };
        const facade = createFacadeStub(plan);
        const component = createComponent(facade, plan.id);
        const menu = component['menu'];
        facade.isDetailLoading.set(true);
        component['requestedDay'].set({ id: plan.id, day: 2 });
        TestBed.tick();
        expect(menu.visibleDay()).toBeNull();
        facade.selectedPlan.set({ ...plan, revision: 'updated' });
        facade.isDetailLoading.set(false);
        TestBed.tick();
        expect(menu.visibleDay()?.number).toBe(2);
        menu.pick(1);
        facade.selectedPlan.set({ ...plan, revision: 'updated' });
        TestBed.tick();
        expect(menu.selected()).toBe(1);
    });
});

describe('MealPlanDetailPageComponent', () => {
    it('loads plan from route param and maps detail view', () => {
        const facade = createFacadeStub(createMealPlan());
        const component = createComponent(facade, 'plan-1');

        expect(facade.loadPlan).toHaveBeenCalledWith('plan-1');
        expect(requiredItem(requiredItem(component['selectedPlanView']()?.days, 0).meals, 0).mealTypeKey).toBe(
            'MEAL_PLANS.MEAL_TYPE.LUNCH',
        );
    });

    it('does not call actions when plan is missing', () => {
        const facade = createFacadeStub(null);
        const component = createComponent(facade, null);

        component['adopt']();
        const open = vi.spyOn(TestBed.inject(FdUiDialogService), 'open');
        component['shopping']();

        expect(facade.adopt).not.toHaveBeenCalled();
        expect(open).not.toHaveBeenCalled();
    });

    it('adopts selected plan and navigates back through facade callback', () => {
        const facade = createFacadeStub(createMealPlan());
        const router = createRouterStub();
        const component = createComponent(facade, 'plan-1', router);

        component['adopt']();
        const onSuccess = requiredItem(facade.adopt.mock.calls, 0)[1];
        onSuccess();

        expect(facade.adopt).toHaveBeenCalledWith('plan-1', expect.any(Function));
        expect(router.navigate).toHaveBeenCalledWith(['/meal-plans'], { queryParams: { source: 'saved' } });
    });

    it.each([null, '2028-02-28'])('passes the selected day to the diary draft without leaving the plan starting %s', startDate => {
        const sample = createMealPlan();
        const secondDay = planDayNumberFromStored(2);
        const day = { ...requiredItem(sample.days, 0), dayNumber: secondDay };
        const plan = { ...sample, days: [day], startDate, isActive: startDate !== null };
        const facade = createFacadeStub(plan);
        const router = createRouterStub();
        const component = createComponent(facade, 'plan-1', router);
        component['menu'].pick(secondDay);

        component['addMealToDiary'](requiredItem(day.meals, 0));

        expect(facade.addMealToDiary).toHaveBeenCalledWith(day.meals[0], startDate === null ? '' : '2028-02-29');
        expect(router.navigate).not.toHaveBeenCalled();
    });

    it('preserves list filters when returning to the list', () => {
        const router = createRouterStub();
        const component = createComponent(createFacadeStub(createMealPlan()), 'plan-1', router);
        component['goBack']();
        expect(router.navigate).toHaveBeenCalledWith(['/meal-plans'], { queryParams: { catalog: '1' }, queryParamsHandling: 'merge' });
    });

    it('opens a preview for the selected plan and navigates only once a list is created', () => {
        const plan = createMealPlan();
        const facade = createFacadeStub(plan);
        const router = createRouterStub();
        const component = createComponent(facade, 'plan-1', router);
        const open = vi.spyOn(TestBed.inject(FdUiDialogService), 'open');
        component['shopping']();
        expect(open).toHaveBeenCalledWith(
            expect.any(Function),
            expect.objectContaining({
                data: { plan, day: 1 },
            }),
        );
        expect(router.navigate).not.toHaveBeenCalled();
    });
});

type FacadeStub = Pick<MealPlanFacade, 'actionErrorKey' | 'addingMealId' | 'hasDetailLoadError' | 'hasMealDraft'> & {
    addMealToDiary: ReturnType<typeof vi.fn>;
    diary: ReturnType<typeof vi.fn<MealPlanDiaryFacade['list']>>;
    productDiary: ReturnType<typeof vi.fn<MealPlanDiaryFacade['listProducts']>>;
    pendingAction: ReturnType<typeof signal<'adopt' | 'delete' | null>>;
    deletePlan: ReturnType<typeof vi.fn<(id: string, onSuccess: () => void) => void>>;
    selectedPlan: ReturnType<typeof signal<MealPlan | null>>;
    personalDestination: ReturnType<typeof signal<null>>;
    isDetailLoading: ReturnType<typeof signal<boolean>>;
    loadPlan: ReturnType<typeof vi.fn<MealPlanFacade['loadPlan']>>;
    retryPlan: ReturnType<typeof vi.fn<MealPlanFacade['retryPlan']>>;
    adopt: ReturnType<typeof vi.fn<(id: string, onSuccess: () => void) => void>>;
};

function createComponent<Result = boolean>(
    facade: FacadeStub,
    routeId: string | null,
    router = createRouterStub(),
    closed = new Subject<Result>(),
): MealPlanDetailPageComponent {
    TestBed.configureTestingModule({
        imports: [MealPlanDetailPageComponent],
        providers: [
            provideTranslateTesting(),
            {
                provide: FdUiDialogService,
                useValue: { open: vi.fn(() => ({ afterClosed: (): Subject<Result> => closed, close: vi.fn() })) },
            },
            provideRouter([]),
        ],
    });
    TestBed.overrideComponent(MealPlanDetailPageComponent, {
        set: {
            providers: [
                PlanMenuFacade,
                { provide: UserService, useValue: { user: signal(null) } },
                { provide: MealPlanDiaryFacade, useValue: { list: facade.diary, listProducts: facade.productDiary } },
                { provide: MealPlanFacade, useValue: facade },
            ],
        },
    });
    vi.spyOn(TestBed.inject(Router), 'navigate').mockImplementation(router.navigate);
    const fixture = TestBed.createComponent(MealPlanDetailPageComponent);
    fixture.componentRef.setInput('id', routeId ?? undefined);
    fixture.detectChanges();
    return fixture.componentInstance;
}

function createRouterStub(): { navigate: ReturnType<typeof vi.fn<Router['navigate']>> } {
    return {
        navigate: vi.fn<Router['navigate']>(async () => {
            await waitForAsyncTasksAsync();
            return true;
        }),
    };
}

function createFacadeStub(plan: MealPlan | null): FacadeStub {
    return {
        addMealToDiary: vi.fn(),
        diary: vi.fn<MealPlanDiaryFacade['list']>().mockReturnValue(of([])),
        productDiary: vi.fn<MealPlanDiaryFacade['listProducts']>().mockReturnValue(of([])),
        pendingAction: signal(null),
        deletePlan: vi.fn(),
        selectedPlan: signal(plan),
        personalDestination: signal(null),
        isDetailLoading: signal(false),
        actionErrorKey: signal(null),
        addingMealId: signal(null),
        hasDetailLoadError: signal(false),
        hasMealDraft: signal(false),
        loadPlan: vi.fn(),
        retryPlan: vi.fn(),
        adopt: vi.fn(),
    };
}

describe('Meal plan nutrition', () => {
    it('hides the average without visible days', () => {
        const visible = signal(menuDays(createMealPlan(), '', 'en', []).slice(0, 1));
        TestBed.configureTestingModule({ providers: [provideTranslateTesting(), { provide: PlanMenuFacade, useValue: { visible } }] });
        const week = TestBed.createComponent(PlanWeekComponent).componentInstance;
        expect(week['average']()).toBe(requiredItem(visible(), 0).calories);
        visible.set([]);
        expect(week['average']()).toBeNull();
    });

    it('shows energy shares only for complete daily totals with some energy', () => {
        TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
        const fixture = TestBed.createComponent(PlanTotalsComponent);
        const day = requiredItem(menuDays(createMealPlan(), '', 'en', []), 0);
        const meal = requiredItem(day.meals, 0);
        const render = (fats: number | null): HTMLElement | null => {
            fixture.componentRef.setInput('day', { ...day, meals: [{ ...meal, proteins: 0, fats, carbs: 0 }] });
            fixture.detectChanges();
            return (fixture.nativeElement as HTMLElement).querySelector('.bar');
        };
        expect(render(null)).toBeNull();
        expect(render(0)).toBeNull();
        const fatGrams = 2;
        expect(render(fatGrams)?.querySelector<HTMLElement>('.fats')?.style.flexGrow).toBe('18');
    });
});
describe('Meal plan deletion confirmation', () => {
    it('does not delete or navigate when confirmation is cancelled', () => {
        const facade = createFacadeStub({ ...createMealPlan(), isCurated: false });
        const router = createRouterStub();
        const cancelled = new Subject<boolean>();
        const component = createComponent(facade, 'plan-1', router, cancelled);
        component['confirmDeletePlan']();
        cancelled.next(false);
        cancelled.complete();
        expect(facade.deletePlan).not.toHaveBeenCalled();
        expect(router.navigate).not.toHaveBeenCalled();
    });

    it('deletes only after explicit confirmation and keeps curated plans protected', () => {
        const facade = createFacadeStub({ ...createMealPlan(), isCurated: false });
        const router = createRouterStub();
        const closed = new Subject<boolean>();
        const component = createComponent(facade, 'plan-1', router, closed);
        component['confirmDeletePlan']();
        expect(facade.deletePlan).not.toHaveBeenCalled();
        closed.next(true);
        expect(facade.deletePlan).toHaveBeenCalledWith('plan-1', expect.any(Function));
        expect(router.navigate).not.toHaveBeenCalled();
        requiredItem(facade.deletePlan.mock.calls, 0)[1]();
        expect(router.navigate).toHaveBeenCalledWith(['/meal-plans'], { queryParams: { catalog: '1' }, queryParamsHandling: 'merge' });
        facade.selectedPlan.set(createMealPlan());
        facade.deletePlan.mockClear();
        component['confirmDeletePlan']();
        expect(facade.deletePlan).not.toHaveBeenCalled();
    });
});

function createMealPlan(): MealPlan {
    return {
        id: entityId<'meal-plan'>('plan-1'),
        name: 'Meal plan',
        description: null,
        dietType: 'Balanced',
        durationDays: planDurationDaysFromStored(TEST_PLAN_DURATION_DAYS),
        targetCaloriesPerDay: 2000,
        isCurated: true,
        days: [
            {
                id: entityId<'meal-plan-day'>('day-1'),
                dayNumber: planDayNumberFromStored(1),
                meals: [
                    {
                        id: entityId<'meal-plan-meal'>('meal-1'),
                        mealType: plannedMealTypeFromStored('Lunch'),
                        recipeId: entityId<'recipe'>('recipe-1'),
                        recipeName: null,
                        servings: plannedServingsFromStored(1),
                        calories: 500,
                    },
                ],
            },
        ],
    };
}
