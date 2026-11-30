import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter, Router } from '@angular/router';
import type { Observable } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { LessonListRouteStateFacade } from '../app/features/lessons/lib/list/lesson-list-route-state.facade';
import { MealPlanListRouteStateFacade } from '../app/features/meal-plans/lib/list/meal-plan-list-route-state.facade';
import { MealListRouteStateFacade } from '../app/features/meals/lib/list/meal-list-route-state.facade';
import { RecipeListRouteStateFacade } from '../app/features/recipes/lib/list/recipe-list-route-state.facade';

describe('Paginated route state before component inputs bind', () => {
    const bookmarkedPage = 3;
    it.each([LessonListRouteStateFacade, MealPlanListRouteStateFacade, MealListRouteStateFacade, RecipeListRouteStateFacade])(
        '%p publishes the bookmarked page once',
        facade => {
            TestBed.configureTestingModule({
                providers: [
                    provideRouter([]),
                    facade,
                    { provide: ActivatedRoute, useValue: { snapshot: { queryParams: { page: String(bookmarkedPage) } } } },
                ],
            });
            const state = TestBed.inject<{ changes: Observable<{ page: number }> }>(facade);
            const seen: number[] = [];
            const subscription = state.changes.subscribe(query => seen.push(query.page));
            TestBed.tick();

            expect(seen).toEqual([bookmarkedPage]);
            subscription.unsubscribe();
        },
    );
});

it('keeps a locally requested recipe page current only until the router commits a different URL', async () => {
    const snapshot = { queryParams: { page: '2' } };
    const navigate = vi.fn().mockResolvedValue(false);
    TestBed.configureTestingModule({
        providers: [
            RecipeListRouteStateFacade,
            { provide: ActivatedRoute, useValue: { snapshot } },
            { provide: Router, useValue: { navigate } },
        ],
    });
    const state = TestBed.inject(RecipeListRouteStateFacade);
    const requestedPage = 3;
    const requested = { ...state.initial, page: requestedPage };

    const writing = state.writeAsync(requested);
    expect(state.isCurrent(requested)).toBe(true);
    snapshot.queryParams = { page: '1' };
    expect(state.isCurrent(requested)).toBe(false);
    await expect(writing).resolves.toBe(false);
});
