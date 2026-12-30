import { inject } from '@angular/core';
import { type ActivatedRouteSnapshot, RedirectCommand, type ResolveFn, Router, type Routes } from '@angular/router';
import { catchError, map, of } from 'rxjs';

import { MEAL_PLAN_PROVIDERS } from '../../composition/meal-plan.providers';
import type { MealPlanId } from '../../shared/models/semantics/entity-id';
import { MealPlanService } from './api/meal-plan.service';
import { MealPlanDiaryFacade } from './lib/meal-plan-diary.facade';

function catalogRequested(route: ActivatedRouteSnapshot): boolean {
    const params = route.queryParamMap;
    return params.get('catalog') === '1' || ['source', 'dietType', 'page'].some(key => params.has(key));
}

const resolveActivePlan: ResolveFn<MealPlanId | null> = route => {
    const router = inject(Router);
    return inject(MealPlanService)
        .getActive()
        .pipe(
            map(plan => {
                if (plan === null || catalogRequested(route)) {
                    return plan?.id ?? null;
                }
                const destination = router.createUrlTree(['/meal-plans', plan.id], { queryParams: route.queryParams });
                return new RedirectCommand(destination, { replaceUrl: true });
            }),
            // An unavailable schedule must not prevent browsing the catalogue.
            catchError(() => of(null)),
        );
};

const routes: Routes = [
    {
        path: '',
        pathMatch: 'full',
        resolve: { activePlanId: resolveActivePlan },
        runGuardsAndResolvers: (previous, next) => catalogRequested(previous) && !catalogRequested(next),
        loadComponent: async () => import('./pages/list/meal-plans-list-page').then(m => m.MealPlansListPageComponent),
    },
    {
        path: 'new',
        loadComponent: async () => import('./pages/builder/meal-plan-builder-page').then(m => m.MealPlanBuilderPageComponent),
    },
    {
        path: ':id',
        providers: [MealPlanDiaryFacade, ...MEAL_PLAN_PROVIDERS],
        loadComponent: async () => import('./pages/detail/meal-plan-detail-page').then(m => m.MealPlanDetailPageComponent),
    },
];

export default routes;
