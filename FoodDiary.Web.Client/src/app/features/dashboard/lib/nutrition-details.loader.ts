import { EMPTY, expand, map, type Observable, of, reduce } from 'rxjs';

import type { DashboardSnapshot } from '../../../shared/models/dashboard.data';
import type { Meal } from '../../../shared/models/meal.data';
import type { DashboardSnapshotQuery } from '../api/dashboard.service';
import { NUTRITION_METRICS } from '../models/nutrition-details.types';
import { hasMatchingNutritionTotal, nutritionDayProgress } from './nutrition-details.mapper';

export type NutritionDay = { snapshot: DashboardSnapshot; meals: Meal[] };
export const NUTRITION_DAY_PAGE_SIZE = 100;

/** Keep a normal day on its original snapshot. Cross-page reads also need to agree with its totals. */
export function completeDashboardMeals(
    snapshot: DashboardSnapshot | null,
    query: DashboardSnapshotQuery,
    request: (page: DashboardSnapshotQuery) => Observable<DashboardSnapshot>,
): Observable<DashboardSnapshot | null> {
    if (snapshot === null || snapshot.meals.total <= snapshot.meals.items.length) {
        return of(snapshot);
    }
    return loadNutritionDay(query, page => (page.page === 1 ? of(snapshot) : request(page))).pipe(
        map(({ meals }) => {
            if (
                !NUTRITION_METRICS.every(metric => hasMatchingNutritionTotal(meals, metric, nutritionDayProgress(snapshot, metric).current))
            ) {
                throw new Error('Nutrition day changed while loading');
            }
            return { ...snapshot, meals: { items: meals, total: meals.length } };
        }),
    );
}

/** Fetches every page before exposing a breakdown, and cancels with its subscriber. */
export function loadNutritionDay(
    query: DashboardSnapshotQuery,
    request: (query: DashboardSnapshotQuery) => Observable<DashboardSnapshot>,
): Observable<NutritionDay> {
    const fetchPage = (page: number): Observable<{ page: number; snapshot: DashboardSnapshot }> =>
        request({ ...query, page, pageSize: NUTRITION_DAY_PAGE_SIZE }).pipe(map(snapshot => ({ page, snapshot })));
    return fetchPage(1).pipe(
        expand(({ page, snapshot }) => {
            if (snapshot.meals.items.length === 0 && snapshot.meals.total > (page - 1) * NUTRITION_DAY_PAGE_SIZE) {
                throw new Error('Incomplete nutrition day');
            }
            return page * NUTRITION_DAY_PAGE_SIZE < snapshot.meals.total ? fetchPage(page + 1) : EMPTY;
        }, 1),
        reduce((state: NutritionDay | null, { snapshot }) => {
            if (
                state !== null &&
                (state.snapshot.meals.total !== snapshot.meals.total ||
                    JSON.stringify(state.snapshot.statistics) !== JSON.stringify(snapshot.statistics))
            ) {
                throw new Error('Nutrition day changed while loading');
            }
            return { snapshot: state?.snapshot ?? snapshot, meals: [...(state?.meals ?? []), ...snapshot.meals.items] };
        }, null),
        map(state => {
            if (
                state === null ||
                state.meals.length !== state.snapshot.meals.total ||
                new Set(state.meals.map(meal => meal.id)).size !== state.meals.length
            ) {
                throw new Error('Incomplete nutrition day');
            }
            return state;
        }),
    );
}
