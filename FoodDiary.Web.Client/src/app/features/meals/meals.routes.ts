import { inject } from '@angular/core';
import { type ActivatedRouteSnapshot, Router, type Routes } from '@angular/router';

import { MEAL_PLAN_PROVIDERS } from '../../composition/meal-plan.providers';
import { editorUnsavedChangesGuard } from '../../shared/forms/editor-unsaved-changes.guard';
import { healthConsentGuard } from '../../shared/privacy/health-consent.guard';
import { MealContainerComponent } from './pages/container/meal-container';
import { mealResolver } from './resolvers/meal.resolver';
import { mealTaskResolver } from './resolvers/meal-task.resolver';

function mealOrTaskChanged(previous: ActivatedRouteSnapshot, next: ActivatedRouteSnapshot): boolean {
    return (
        previous.paramMap.get('id') !== next.paramMap.get('id') || previous.queryParamMap.get('taskId') !== next.queryParamMap.get('taskId')
    );
}

// Notification tracking and diary filters can change without starting a new draft.
const draftParameters = ['dateFrom', 'dateTo', 'mealAt', 'mealType', 'manual'];

const routes: Routes = [
    {
        path: '',
        component: MealContainerComponent,
        children: [
            {
                path: '',
                canActivate: [healthConsentGuard],
                providers: [...MEAL_PLAN_PROVIDERS],
                loadComponent: async () => import('./pages/list/meal-list').then(m => m.MealListComponent),
            },
            {
                path: 'add',
                resolve: { diaryTask: mealTaskResolver, draftId: () => inject(Router).currentNavigation()?.id },
                runGuardsAndResolvers: (previous, next) =>
                    mealOrTaskChanged(previous, next) ||
                    draftParameters.some(key => previous.queryParamMap.get(key) !== next.queryParamMap.get(key)),
                canDeactivate: [editorUnsavedChangesGuard],
                loadComponent: async () => import('./pages/manage/meal-add/meal-add').then(m => m.MealAddComponent),
            },
            {
                path: ':id/edit',
                runGuardsAndResolvers: mealOrTaskChanged,
                canActivate: [healthConsentGuard],
                canDeactivate: [editorUnsavedChangesGuard],
                loadComponent: async () => import('./pages/manage/meal-edit/meal-edit').then(m => m.MealEditComponent),
                resolve: { meal: mealResolver, diaryTask: mealTaskResolver },
            },
        ],
    },
];

export default routes;
