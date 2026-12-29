import { type Signal, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';

const TEST_PLAN_DURATION_DAYS = 7;

import { waitForAsyncTasksAsync } from '../../../../../testing/async-testing';
import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { MealPlanBookmarksFacade } from '../../lib/list/meal-plan-bookmarks.facade';
import { MealPlanListFacade } from '../../lib/list/meal-plan-list.facade';
import type { MealPlanListQuery } from '../../lib/list/meal-plan-list-query';
import { MealPlanListRouteStateFacade } from '../../lib/list/meal-plan-list-route-state.facade';
import type { DietType, MealPlanSummary } from '../../models/meal-plan.data';
import { planDurationDaysFromStored } from '../../models/meal-plan-values';
import { MealPlansListPageComponent } from './meal-plans-list-page';

describe('MealPlansListPageComponent', () => {
    it('uses the first value from a repeated diet filter in the bound list query', () => {
        const bind = vi.fn<(query: Signal<MealPlanListQuery>) => void>();
        TestBed.configureTestingModule({ providers: [provideTranslateTesting(), { provide: Router, useValue: createRouterStub() }] });
        TestBed.overrideComponent(MealPlansListPageComponent, {
            set: {
                providers: [
                    { provide: MealPlanBookmarksFacade, useValue: {} },
                    { provide: MealPlanListFacade, useValue: createFacadeStub() },
                    { provide: MealPlanListRouteStateFacade, useValue: { bind } },
                ],
            },
        });
        const fixture = TestBed.createComponent(MealPlansListPageComponent);
        fixture.componentRef.setInput('dietType', ['Vegan', 'Keto']);

        expect(bind).toHaveBeenCalledOnce();
        expect(requiredItem(bind.mock.calls, 0)[0]()).toMatchObject({ dietType: 'Vegan' });
    });

    it('maps the catalogue plans to cards', () => {
        const facade = createFacadeStub([createSummary({ dietType: 'Vegan' })]);
        const component = createComponent(facade);

        expect(component['planCards']()[0]).toMatchObject({
            id: 'plan-1',
            dietTypeKey: 'MEAL_PLANS.DIET_TYPE.VEGAN',
        });
    });

    it('filters plans by selected diet type', () => {
        const facade = createFacadeStub();
        const component = createComponent(facade);

        component['filterByDiet']('Keto');

        expect(facade.loadPlans).toHaveBeenLastCalledWith('Keto');
    });

    it('navigates to selected plan detail', () => {
        const facade = createFacadeStub();
        const router = createRouterStub();
        const component = createComponent(facade, router);

        component['openPlan'](entityId<'meal-plan'>('plan-1'));

        expect(router.navigate).toHaveBeenCalledWith(['/meal-plans', 'plan-1'], {
            queryParams: { catalog: '1' },
            queryParamsHandling: 'merge',
        });
    });
});

type FacadeStub = {
    dietTypeFilter: ReturnType<typeof signal<DietType | null>>;
    plans: ReturnType<typeof signal<MealPlanSummary[]>>;
    isLoading: ReturnType<typeof signal<boolean>>;
    loadPlans: ReturnType<typeof vi.fn<(dietType: DietType | null) => void>>;
};

function createComponent(facade: FacadeStub, router = createRouterStub()): MealPlansListPageComponent {
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            { provide: MealPlanBookmarksFacade, useValue: {} },
            { provide: MealPlanListFacade, useValue: facade },
            { provide: MealPlanListRouteStateFacade, useValue: { bind: vi.fn() } },
            { provide: Router, useValue: router },
        ],
    });

    return TestBed.runInInjectionContext(() => new MealPlansListPageComponent());
}

function createRouterStub(): { navigate: ReturnType<typeof vi.fn<(commands: string[]) => Promise<boolean>>> } {
    return {
        navigate: vi.fn(async () => {
            await waitForAsyncTasksAsync();
            return true;
        }),
    };
}

function createFacadeStub(plans: MealPlanSummary[] = []): FacadeStub {
    return {
        dietTypeFilter: signal<DietType | null>(null),
        plans: signal(plans),
        isLoading: signal(false),
        loadPlans: vi.fn(),
    };
}

function createSummary(overrides: Partial<MealPlanSummary> = {}): MealPlanSummary {
    return {
        id: entityId<'meal-plan'>('plan-1'),
        name: 'Meal plan',
        description: null,
        dietType: 'Balanced',
        durationDays: planDurationDaysFromStored(TEST_PLAN_DURATION_DAYS),
        targetCaloriesPerDay: 2000,
        isCurated: true,
        totalRecipes: 21,
        ...overrides,
    };
}
